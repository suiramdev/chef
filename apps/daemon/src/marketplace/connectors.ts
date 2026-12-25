import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { Database } from "@chef/database";
import {
  BundledConnectors,
  CatalogTimestamp,
  type ConnectorListing,
  type ConnectorUpdates,
  MarketplaceCategory,
  MarketplaceConnector,
} from "@chef/domain";
import { Option, Schema } from "effect";
import { log } from "evlog";

import { digest, download, isTrusted } from "./download";

export const connectorCatalogUrl = "https://suiramdev.github.io/chef-catalog/v1/catalog.json";

const checkIntervalMs = 4 * 60 * 60 * 1000;
const catalogLimit = 1024 * 1024;
const logoLimit = 64 * 1024;

const decodeBundled = Schema.decodeUnknownSync(Schema.fromJsonString(BundledConnectors));

export async function readBundledConnectors(from: string): Promise<BundledConnectors | null> {
  for (let directory = from; ; directory = dirname(directory)) {
    const file = join(directory, "marketplace", "connectors.json");

    if (existsSync(file)) return decodeBundled(await readFile(file, "utf8"));

    if (dirname(directory) === directory) return null;
  }
}

const decodeCatalog = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      schemaVersion: Schema.Literal(1),
      updatedAt: CatalogTimestamp,
      categories: Schema.Array(Schema.Unknown),
      connectors: Schema.Array(Schema.Unknown),
    }),
  ),
);

const HostedConnector = Schema.Struct({
  ...MarketplaceConnector.fields,
  logo: Schema.optional(
    Schema.Struct({
      path: Schema.String.check(Schema.isPattern(/^logos\/[a-z0-9-]+\.(svg|png)$/)),
      sha256: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
    }),
  ),
});

type HostedConnector = typeof HostedConnector.Type;

const decodeCategory = Schema.decodeUnknownOption(MarketplaceCategory);
const decodeConnector = Schema.decodeUnknownOption(HostedConnector);

const digestOfLogo = (logo: string) => digest(Buffer.from(logo.split(",")[1] ?? "", "base64"));

export const uniqueBySlug = <Entry extends { readonly slug: string }>(
  entries: ReadonlyArray<Entry>,
) => [...new Map(entries.toReversed().map((entry) => [entry.slug, entry])).values()].toReversed();

function withRetired(
  listing: Omit<ConnectorListing, "retired">,
  previous: ConnectorListing | null,
): ConnectorListing {
  const listed = new Set(listing.connectors.map(({ slug }) => slug));

  return {
    ...listing,
    retired: uniqueBySlug([...(previous?.connectors ?? []), ...(previous?.retired ?? [])]).filter(
      ({ slug }) => !listed.has(slug),
    ),
  };
}

export interface ConnectorCatalogOptions {
  readonly database: Pick<
    Database,
    "connectorCatalog" | "setConnectorUpdates" | "saveConnectorListing"
  >;
  readonly bundled: BundledConnectors | null;
  readonly follow: () => Promise<void>;
  readonly changed: () => void;
  readonly url?: string;
  readonly intervalMs?: number;
}

export class ConnectorCatalog {
  private listing: ConnectorListing;
  private automatic = false;
  private revision = 0;
  private checking: AbortController | undefined;
  private timer: NodeJS.Timeout | undefined;
  private closed = false;
  private readonly url: string;

  constructor(private readonly options: ConnectorCatalogOptions) {
    const { bundled, url = connectorCatalogUrl } = options;

    if (!isTrusted(url)) throw new Error("The connector catalog needs an https address.");

    this.url = url;
    this.listing = {
      updatedAt: bundled?.updatedAt ?? "1970-01-01T00:00:00.000Z",
      categories: bundled?.categories ?? [],
      connectors: bundled?.connectors ?? [],
      retired: [],
    };
  }

  async open(): Promise<void> {
    const { automatic, listing } = await this.options.database.connectorCatalog();

    this.automatic = automatic;

    if (!listing) return;

    this.listing =
      listing.updatedAt >= this.listing.updatedAt
        ? withRetired(
            {
              ...listing,
              categories: uniqueBySlug([...listing.categories, ...this.listing.categories]),
            },
            { ...this.listing, retired: listing.retired },
          )
        : withRetired(this.listing, listing);
  }

  start(): void {
    if (!this.automatic || this.closed) return;

    clearInterval(this.timer);
    this.timer = setInterval(() => void this.check(), this.options.intervalMs ?? checkIntervalMs);
    this.timer.unref();
    void this.follow().then(() => this.check());
  }

  close(): void {
    this.closed = true;
    this.stop();
  }

  current(): ConnectorListing {
    return this.listing;
  }

  find(slug: string): MarketplaceConnector | undefined {
    return this.listing.connectors.find((connector) => connector.slug === slug);
  }

  updatesAutomatically(): boolean {
    return this.automatic && !this.closed;
  }

  state(): ConnectorUpdates {
    return {
      automatic: this.automatic,
      revision: `${this.listing.updatedAt}#${this.revision}`,
    };
  }

  async setAutomatic(automatic: boolean): Promise<void> {
    if (!automatic) {
      this.automatic = false;
      this.stop();
    }

    await this.options.database.setConnectorUpdates(automatic);
    log.info({ action: "connector_updates_set", automatic });

    if (automatic && !this.automatic) {
      this.automatic = true;
      this.start();
    }
  }

  async check(): Promise<void> {
    if (!this.updatesAutomatically() || this.checking) return;

    const controller = new AbortController();

    this.checking = controller;

    await this.refresh(controller.signal).catch((cause: unknown) => {
      if (!controller.signal.aborted)
        log.warn({ action: "connector_catalog_check_failed", reason: String(cause) });
    });

    if (this.checking === controller) this.checking = undefined;
  }

  private async refresh(signal: AbortSignal): Promise<void> {
    const listing = await this.load(signal);

    if (
      signal.aborted ||
      listing === null ||
      !(await this.options.database.saveConnectorListing(listing)) ||
      signal.aborted
    )
      return;

    this.listing = listing;
    this.revision += 1;
    log.info({
      action: "connector_catalog_updated",
      updatedAt: listing.updatedAt,
      connectors: listing.connectors.length,
    });

    await this.follow();
    this.options.changed();
  }

  private stop(): void {
    clearInterval(this.timer);
    this.checking?.abort();
    this.checking = undefined;
  }

  private follow(): Promise<void> {
    return this.options
      .follow()
      .catch((cause: unknown) =>
        log.warn({ action: "connector_follow_failed", reason: String(cause) }),
      );
  }

  private async load(signal: AbortSignal): Promise<ConnectorListing | null> {
    const catalog = decodeCatalog(
      (await download(this.url, catalogLimit, signal)).toString("utf8"),
    );

    const previous = this.listing;

    if (catalog.updatedAt < previous.updatedAt) return null;

    const categories = uniqueBySlug([
      ...catalog.categories.flatMap((entry) => Option.toArray(decodeCategory(entry))),
      ...(this.options.bundled?.categories ?? []),
    ]);

    const known = new Set(categories.map(({ slug }) => slug));
    const hosted = uniqueBySlug(
      catalog.connectors
        .flatMap((entry) => Option.toArray(decodeConnector(entry)))
        .filter(({ url, category }) => isTrusted(url) && known.has(category)),
    );

    if (hosted.length === 0) throw new Error("The catalog lists no connector Chef can read.");

    if (hosted.length < catalog.connectors.length)
      log.warn({
        action: "connector_entries_skipped",
        skipped: catalog.connectors.length - hosted.length,
      });

    const connectors = await Promise.all(
      hosted.map(async ({ logo, ...connector }): Promise<MarketplaceConnector> => {
        const image = logo && (await this.logo(connector.slug, logo, signal));

        return image === undefined ? connector : { ...connector, logo: image };
      }),
    );

    const listing = withRetired({ updatedAt: catalog.updatedAt, categories, connectors }, previous);

    return JSON.stringify(listing) === JSON.stringify(previous) ? null : listing;
  }

  private async logo(
    slug: string,
    { path, sha256 }: NonNullable<HostedConnector["logo"]>,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const saved = this.find(slug)?.logo;

    if (saved !== undefined && digestOfLogo(saved) === sha256) return saved;

    return download(new URL(path, this.url).href, logoLimit, signal).then(
      (content) => {
        if (digest(content) === sha256)
          return `data:image/${path.endsWith(".svg") ? "svg+xml" : "png"};base64,${content.toString("base64")}`;

        log.warn({ action: "connector_logo_mismatch", slug });

        return saved;
      },
      (cause: unknown) => {
        log.warn({ action: "connector_logo_failed", slug, reason: String(cause) });

        return saved;
      },
    );
  }
}
