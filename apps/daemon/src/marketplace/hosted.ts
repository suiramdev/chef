import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { CatalogTimestamp, type HostedCatalogState } from "@chef/domain";
import { Option, Schema } from "effect";
import { log } from "evlog";

import { hasErrorCode } from "../shared/errors";
import { digest, download, isTrusted } from "./download";
import { replaceFolder } from "./folders";
import { type MarketplaceSource, readMarketplace } from "./source";

export const hostedMarketplaceUrl = "https://suiramdev.github.io/chef-catalog/v1/marketplace.json";

const checkIntervalMs = 4 * 60 * 60 * 1000;
const firstDownloadIntervalMs = 30_000;
const retryWaitMs = 20_000;
const bundleTimeoutMs = 5 * 60_000;
const indexLimit = 64 * 1024;
const bundleLimit = 16 * 1024 * 1024;
const contentLimit = 64 * 1024 * 1024;
const versionFile = "version.json";

const Sha256 = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/));

const decodeIndex = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      schemaVersion: Schema.Literal(1),
      updatedAt: CatalogTimestamp,
      bundle: Schema.Struct({
        path: Schema.String.check(Schema.isPattern(/^marketplace\/[0-9a-f]{64}\.json\.gz$/)),
        sha256: Sha256,
      }),
    }),
  ),
);

const isBundledPath = (path: string) =>
  path === "catalog.json" ||
  (/^(agents|skills|packs)\//.test(path) &&
    path
      .split("/")
      .every((part) => part !== "" && part !== "." && part !== ".." && !/[\\:\0]/.test(part)));

const decodeBundle = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      schemaVersion: Schema.Literal(1),
      files: Schema.Array(
        Schema.Struct({
          path: Schema.String.check(Schema.makeFilter(isBundledPath)),
          executable: Schema.Boolean,
          content: Schema.String,
        }),
      ),
    }),
  ),
);

const Version = Schema.fromJsonString(
  Schema.Struct({ updatedAt: CatalogTimestamp, sha256: Sha256 }),
);

type Version = typeof Version.Type;

const decodeVersion = Schema.decodeUnknownOption(Version);
const encodeVersion = Schema.encodeSync(Version);
const unzip = promisify(gunzip);

export interface HostedMarketplaceOptions {
  readonly directory: string;
  readonly replace: (work: () => Promise<void>) => Promise<void>;
  readonly changed: () => void;
  readonly url?: string;
  readonly intervalMs?: number;
}

export class HostedMarketplace {
  private source: MarketplaceSource | null = null;
  private version: Version | null = null;
  private failed = false;
  private changes = 0;
  private checking: Promise<void> | undefined;
  private timer: NodeJS.Timeout | undefined;
  private readonly closing = new AbortController();
  private readonly url: string;

  constructor(private readonly options: HostedMarketplaceOptions) {
    const { url = hostedMarketplaceUrl } = options;

    if (!isTrusted(url)) throw new Error("The Marketplace needs an https address.");

    this.url = url;
  }

  async open(): Promise<void> {
    const { directory } = this.options;

    this.source = await readMarketplace(directory).catch((cause: unknown) => {
      if (!hasErrorCode(cause, "ENOENT"))
        log.warn({ action: "marketplace_copy_unreadable", reason: String(cause) });

      return null;
    });

    this.version = Option.getOrNull(
      decodeVersion(await readFile(join(directory, versionFile), "utf8").catch(() => null)),
    );
  }

  start(): void {
    void this.check();
  }

  close(): void {
    this.closing.abort();
    clearTimeout(this.timer);
  }

  current(): MarketplaceSource | null {
    return this.source;
  }

  state(): HostedCatalogState {
    if (this.source !== null) return "ready";

    return this.failed ? "unavailable" : "loading";
  }

  revision(): string {
    return `${this.version?.updatedAt ?? ""}#${this.changes}`;
  }

  async retry(): Promise<void> {
    if (this.source === null)
      await Promise.race([this.check(), delay(retryWaitMs, undefined, { ref: false })]);
  }

  check(): Promise<void> {
    if (this.closing.signal.aborted) return Promise.resolve();

    clearTimeout(this.timer);

    return (this.checking ??= this.refresh()
      .catch((cause: unknown) => {
        if (this.closing.signal.aborted) return;
        log.warn({ action: "marketplace_check_failed", reason: String(cause) });

        if (this.source !== null || this.failed) return;
        this.failed = true;
        this.announce();
      })
      .finally(() => {
        this.checking = undefined;
        this.schedule();
      }));
  }

  private schedule(): void {
    if (this.closing.signal.aborted) return;

    const { intervalMs = checkIntervalMs } = this.options;

    this.timer = setTimeout(
      () => void this.check(),
      this.source === null ? Math.min(intervalMs, firstDownloadIntervalMs) : intervalMs,
    );

    this.timer.unref();
  }

  private announce(): void {
    this.changes += 1;
    this.options.changed();
  }

  private async refresh(): Promise<void> {
    const { signal } = this.closing;
    const { updatedAt, bundle } = decodeIndex(
      (await download(this.url, indexLimit, signal)).toString("utf8"),
    );

    if (
      this.source !== null &&
      this.version !== null &&
      (updatedAt < this.version.updatedAt || bundle.sha256 === this.version.sha256)
    )
      return;

    const content = await download(
      new URL(bundle.path, this.url).href,
      bundleLimit,
      signal,
      bundleTimeoutMs,
    );

    if (digest(content) !== bundle.sha256)
      throw new Error("The Marketplace download doesn't match its checksum.");

    const { files } = decodeBundle(
      (await unzip(content, { maxOutputLength: contentLimit })).toString("utf8"),
    );

    const version = { updatedAt, sha256: bundle.sha256 };

    await this.options.replace(async () => {
      signal.throwIfAborted();
      await this.save(files, version);
    });

    log.info({ action: "marketplace_updated", ...version });
    this.announce();
  }

  private async save(
    files: ReturnType<typeof decodeBundle>["files"],
    version: Version,
  ): Promise<void> {
    const { directory } = this.options;

    await replaceFolder(directory, async (staging) => {
      for (const { path, executable, content } of files) {
        const file = join(staging, path);

        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, Buffer.from(content, "base64"), { mode: executable ? 0o755 : 0o644 });
      }

      await writeFile(join(staging, versionFile), encodeVersion(version));
      await readMarketplace(staging);
    });

    this.source = await readMarketplace(directory);
    this.version = version;
  }
}
