import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { Api, Model, ModelAuth, ModelsStore, ModelsStoreEntry } from "@earendil-works/pi-ai";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { Effect, Option, Schema } from "effect";
import { log } from "evlog";

import { attempt, runPromise } from "../../shared/errors";

type ChatModel = Model<Api>;

const providerId = "anthropic";
const refreshIntervalMs = 2 * 60 * 60 * 1000;
const retryIntervalMs = 5 * 60 * 1000;
const requestTimeoutMs = 5000;
const maximumPages = 10;

const Listing = Schema.Struct({
  checkedAt: Schema.Number,
  models: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
});

type Listing = typeof Listing.Type;

const StoredListings = Schema.fromJsonString(Schema.Record(Schema.String, Listing));
const decodeListings = Schema.decodeUnknownOption(StoredListings);
const encodeListings = Schema.encodeSync(StoredListings);

const ModelPage = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({ id: Schema.String, display_name: Schema.optional(Schema.String) }),
  ),
  has_more: Schema.optional(Schema.Boolean),
  last_id: Schema.optional(Schema.NullOr(Schema.String)),
});

const decodeModelPage = Schema.decodeUnknownSync(ModelPage);

interface Revision {
  readonly family: string;
  readonly major: number;
  readonly minor: number;
  readonly dated: boolean;
}

// SAFETY: only claude-<family>-<major>[-<minor>][-<yyyymmdd>] is read as a revision; variants with another suffix (fast, batch) and older id shapes stay undiscovered rather than inheriting capabilities they may not have.
function revisionOf(id: string): Revision | undefined {
  const match = /^claude-([a-z]+)-(\d+)(?:[-.](\d{1,2}))?(?:-(\d{8}))?$/.exec(id);

  if (!match?.[1] || !match[2]) return undefined;

  return {
    family: match[1],
    major: Number(match[2]),
    minor: Number(match[3] ?? 0),
    dated: match[4] !== undefined,
  };
}

interface RevisionRule {
  readonly families: readonly string[];
  readonly major: number;
  readonly minor: number;
  readonly cost: Pick<ChatModel["cost"], "input" | "output" | "cacheRead" | "cacheWrite">;
}

// SAFETY: a discovered revision inherits everything from its closest earlier sibling; a rule only records what the vendor documents as different. Fable 5.2 and Mythos 5.2 keep the 5.1 limits, thinking and tool rules and cut the price: https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2#pricing
const revisionRules: readonly RevisionRule[] = [
  {
    families: ["fable", "mythos"],
    major: 5,
    minor: 2,
    cost: { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  },
];

// SAFETY: the provider's list endpoint reports no thinking mode, modalities, limits or prices, so a model Pi doesn't ship is built from the newest sibling of its family that Pi does ship, at or below its revision. A family Pi has never seen has no trustworthy capabilities and is left out.
function inherit(
  listed: Listing["models"][number],
  known: readonly ChatModel[],
): ChatModel | undefined {
  const target = revisionOf(listed.id);

  if (!target) return undefined;

  const sibling = known
    .flatMap((model) => {
      const revision = revisionOf(model.id);

      return revision &&
        revision.family === target.family &&
        (revision.major < target.major ||
          (revision.major === target.major && revision.minor <= target.minor))
        ? [{ model, revision }]
        : [];
    })
    .toSorted(
      (left, right) =>
        right.revision.major - left.revision.major ||
        right.revision.minor - left.revision.minor ||
        Number(left.revision.dated) - Number(right.revision.dated),
    )[0]?.model;

  if (!sibling) return undefined;

  const rule = revisionRules.find(
    (candidate) =>
      candidate.families.includes(target.family) &&
      candidate.major === target.major &&
      candidate.minor === target.minor,
  );

  return {
    ...sibling,
    id: listed.id,
    name: listed.name,
    cost: rule ? { ...sibling.cost, ...rule.cost } : sibling.cost,
  };
}

// SAFETY: a subscription token is sent as a bearer token with the OAuth beta, exactly as Pi sends it on a message request; no client identity is claimed.
function requestHeaders(auth: ModelAuth): Headers {
  const headers = new Headers({ accept: "application/json", "anthropic-version": "2023-06-01" });

  for (const [name, value] of Object.entries(auth.headers ?? {}))
    if (value !== null) headers.set(name, value);

  if (auth.apiKey?.includes("sk-ant-oat")) {
    headers.set("authorization", `Bearer ${auth.apiKey}`);
    headers.set("anthropic-beta", "oauth-2025-04-20");
  } else if (auth.apiKey) headers.set("x-api-key", auth.apiKey);

  return headers;
}

async function listModels(
  baseUrl: string,
  auth: ModelAuth,
  signal: AbortSignal,
): Promise<Listing["models"]> {
  const models: Array<Listing["models"][number]> = [];
  let after: string | undefined;

  for (let page = 0; page < maximumPages; page += 1) {
    const url = new URL(`${baseUrl.replace(/\/+$/, "")}/v1/models`);

    url.searchParams.set("limit", "1000");

    if (after) url.searchParams.set("after_id", after);

    const response = await fetch(url, { headers: requestHeaders(auth), signal });

    if (!response.ok) throw new Error(`The model list request answered ${response.status}.`);

    const body = decodeModelPage(await response.json());

    for (const model of body.data)
      models.push({ id: model.id, name: model.display_name ?? model.id });

    if (!body.has_more || !body.last_id) break;

    after = body.last_id;
  }

  return models;
}

// SAFETY: Pi overlays whatever its models store holds for a built-in provider on that provider's bundled models, offline, and keeps the overlay when an extension recomposes the provider. Chef owns that store: it persists only the provider's own listing (ids and names) and derives the model rows on every read from the models the running Pi ships, so a Pi upgrade that brings a model natively, or better sibling data, wins without a migration.
export class PiModelDiscovery implements ModelsStore {
  private readonly entries = new Map<string, ModelsStoreEntry>();
  private known: readonly ChatModel[] = [];
  private listings: Promise<Map<string, Listing>> | undefined;
  private running: Promise<void> | undefined;
  private failedAt = 0;

  constructor(private readonly file: string) {}

  // SAFETY: called before the runtime's first refresh, while the provider still lists only what Pi ships and what models.json defines; a model the user defined there is known and never replaced.
  capture(runtime: ModelRuntime): void {
    this.known = runtime.getModels(providerId);
  }

  async read(id: string): Promise<ModelsStoreEntry | undefined> {
    if (id !== providerId) return this.entries.get(id);

    const listing = (await this.load()).get(providerId);

    if (!listing) return undefined;

    const shipped = new Set(this.known.map((model) => model.id));

    return {
      models: listing.models.flatMap((listed) => {
        const model = shipped.has(listed.id) ? undefined : inherit(listed, this.known);

        return model ? [model] : [];
      }),
      checkedAt: listing.checkedAt,
      // SAFETY: Pi ignores an entry older than its bundled model data; the rows are derived from that data on this read.
      lastModified: Date.now(),
    };
  }

  async write(id: string, entry: ModelsStoreEntry): Promise<void> {
    if (id !== providerId) this.entries.set(id, entry);
  }

  async delete(id: string): Promise<void> {
    this.entries.delete(id);
  }

  // SAFETY: the only network call is the provider's own model list, made with the credential that provider already uses; it is skipped while a listing is fresh, when Pi runs offline (PI_OFFLINE) and when the provider has no credential, and a failure keeps the previous listing.
  refresh(runtime: ModelRuntime, signal: AbortSignal): Promise<void> {
    this.running ??= this.discover(runtime, signal).finally(() => {
      this.running = undefined;
    });

    return this.running;
  }

  private async discover(runtime: ModelRuntime, signal: AbortSignal): Promise<void> {
    if (process.env.PI_OFFLINE !== undefined) return;

    const listings = await this.load();
    const checkedAt = listings.get(providerId)?.checkedAt ?? 0;
    const started = Date.now();

    if (started - checkedAt < refreshIntervalMs || started - this.failedAt < retryIntervalMs)
      return;

    await runPromise(
      attempt(async () => {
        const resolved = await runtime.getAuth(providerId, { signal });
        const baseUrl = resolved?.auth.baseUrl ?? runtime.getProvider(providerId)?.baseUrl;

        if (!resolved || !baseUrl) return;

        const models = await listModels(
          baseUrl,
          resolved.auth,
          AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
        );

        listings.set(providerId, { checkedAt: Date.now(), models });
        await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
        await writeFile(`${this.file}.tmp`, encodeListings(Object.fromEntries(listings)), {
          mode: 0o600,
        });

        await rename(`${this.file}.tmp`, this.file);
        await runtime.refresh({ allowNetwork: false, providers: [providerId] });

        const shipped = new Set(this.known.map((model) => model.id));

        log.info({
          action: "pi_models_discovered",
          providerId,
          listed: models.length,
          added: runtime
            .getModels(providerId)
            .filter((model) => !shipped.has(model.id))
            .map((model) => model.id),
          durationMs: Date.now() - started,
        });
      }).pipe(
        Effect.catch((cause) =>
          Effect.sync(() => {
            this.failedAt = Date.now();
            log.warn({
              action: "pi_models_discovery_failed",
              providerId,
              reason: cause instanceof Error ? cause.message : String(cause),
              durationMs: Date.now() - started,
            });
          }),
        ),
      ),
    );
  }

  // SAFETY: an unreadable or outdated file is the same as no listing; the next discovery rewrites it.
  private load(): Promise<Map<string, Listing>> {
    this.listings ??= readFile(this.file, "utf8").then(
      (text) => new Map(Object.entries(Option.getOrElse(decodeListings(text), () => ({})))),
      () => new Map(),
    );

    return this.listings;
  }
}
