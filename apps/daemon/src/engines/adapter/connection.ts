import { Readable, Writable } from "node:stream";

import {
  client,
  type ClientContext,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type QuotaPool,
  RequestError,
  type RequestPermissionRequest,
  type SessionConfigOption,
  type SessionUpdate,
} from "@agentclientprotocol/sdk/unstable";
import { Effect, Option, Predicate, Schema } from "effect";

import type { AgentLaunch } from "./agents";
import { endProcessTree, startCommandLine } from "./command-line";

const stderrKept = 4000;
const exitGraceMs = 3000;
const startupMs = 60_000;

export interface ConnectionHandlers {
  readonly update?: (sessionId: string, update: SessionUpdate) => void;
  readonly permitted?: (request: RequestPermissionRequest, signal: AbortSignal) => Promise<boolean>;
  readonly quota?: (pools: ReadonlyArray<QuotaPool>) => void;
}

export interface AgentConnection {
  readonly agent: ClientContext;
  readonly capabilities: AgentFeatures;
  readonly closed: AbortSignal;
  readonly failure: (cause: unknown) => Error;
  readonly close: () => Promise<void>;
}

const Supported = Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)));

const Initialized = Schema.Struct({
  protocolVersion: Schema.Number,
  agentCapabilities: Schema.optional(
    Schema.Struct({
      loadSession: Schema.optional(Schema.Boolean),
      quota: Supported,
      auth: Schema.optional(Schema.NullOr(Schema.Struct({ status: Supported }))),
      mcpCapabilities: Schema.optional(Schema.Struct({ http: Schema.optional(Schema.Boolean) })),
      sessionCapabilities: Schema.optional(
        Schema.Struct({
          fork: Supported,
          options: Supported,
          resume: Supported,
          systemPrompt: Supported,
        }),
      ),
    }),
  ),
  _meta: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        steering: Schema.optional(Schema.Struct({ supported: Schema.optional(Schema.Boolean) })),
      }),
    ),
  ),
});

const decodeInitialized = Schema.decodeUnknownSync(Initialized);

export interface AgentFeatures {
  readonly fork: boolean;
  readonly options: boolean;
  readonly quota: boolean;
  readonly resume: boolean;
  readonly load: boolean;
  readonly steering: boolean;
  readonly systemPrompt: boolean;
}

const QuotaExceeded = Schema.Struct({
  code: Schema.Literal(-32_003),
  data: Schema.optional(
    Schema.NullOr(Schema.Struct({ resetsAt: Schema.optional(Schema.NullOr(Schema.String)) })),
  ),
});

const decodeQuotaExceeded = Schema.decodeUnknownOption(QuotaExceeded);

export type AgentFailure =
  | { readonly kind: "limited"; readonly until: number | null }
  | { readonly kind: "signed-out" };

const limitPattern =
  /usage.?limit|limit reached|hit your .*limit|insufficient_quota|quota exceeded|credit balance|out of (?:extra usage|credits)/i;

const signedOutPattern =
  /not logged in|please run \/login|sign in again|authentication_error|invalid (?:x-)?api.?key|oauth token (?:has )?(?:expired|been revoked)/i;

export function agentFailure(cause: unknown): AgentFailure | undefined {
  const exceeded = Option.getOrUndefined(decodeQuotaExceeded(cause));

  if (exceeded) {
    const until = Date.parse(exceeded.data?.resetsAt ?? "");

    return { kind: "limited", until: Number.isFinite(until) && until > Date.now() ? until : null };
  }

  if (cause instanceof RequestError && cause.code === -32_000) return { kind: "signed-out" };

  const message = cause instanceof Error ? cause.message : String(cause);

  if (limitPattern.test(message)) return { kind: "limited", until: null };

  return signedOutPattern.test(message) ? { kind: "signed-out" } : undefined;
}

const details = Schema.decodeUnknownOption(Schema.Struct({ details: Schema.String }));

const signalGroup = (pid: number, signal: NodeJS.Signals): void =>
  Effect.runSync(Effect.try(() => process.kill(-pid, signal)).pipe(Effect.ignore));

export async function connectAgent(
  name: string,
  launch: AgentLaunch,
  cwd: string,
  handlers: ConnectionHandlers,
): Promise<AgentConnection> {
  const grouped = process.platform !== "win32";
  const { child, stdin, stdout, stderr } = startCommandLine(launch.command, launch.args, {
    cwd,
    env: { ...launch.environment },
    detached: grouped,
  });

  let errors = "";
  let spawnFailure: Error | undefined;

  stderr.on("data", (chunk: Buffer) => {
    errors = (errors + chunk.toString("utf8")).slice(-stderrKept);
  });

  const exited = new Promise<void>((resolve) => {
    child.once("close", () => resolve());
    child.once("error", (cause) => {
      spawnFailure = cause;
      resolve();
    });
  });

  stdin.on("error", () => undefined);

  const connection = client({ name: "chef" })
    .onNotification(methods.client.session.update, ({ params }) =>
      handlers.update?.(params.sessionId, params.update),
    )
    .onNotification(methods.client.quota.statusUpdate, ({ params }) =>
      handlers.quota?.(params.pools),
    )
    .onRequest(methods.client.session.requestPermission, async ({ params, signal }) => {
      const allowed = (await handlers.permitted?.(params, signal)) ?? false;
      const option = params.options.find(
        ({ kind }) => kind === (allowed ? "allow_once" : "reject_once"),
      );

      return {
        outcome: option
          ? { outcome: "selected" as const, optionId: option.optionId }
          : { outcome: "cancelled" as const },
      };
    })
    .connect(ndJsonStream(Writable.toWeb(stdin), Readable.toWeb(stdout)));

  const kill = (signal: NodeJS.Signals) => {
    if (child.pid === undefined || child.exitCode !== null) return;

    if (grouped) signalGroup(child.pid, signal);
    else endProcessTree(child.pid);
  };

  const close = async () => {
    connection.close();
    kill("SIGTERM");

    const forced = setTimeout(() => kill("SIGKILL"), exitGraceMs);

    await exited;
    clearTimeout(forced);
  };

  const failure = (cause: unknown): Error => {
    if (spawnFailure) return new Error(`${name} couldn't start. ${spawnFailure.message}`);

    const detail =
      cause instanceof RequestError
        ? Option.getOrUndefined(details(cause.data))?.details
        : undefined;

    const message = cause instanceof Error ? cause.message : String(cause);

    if (connection.signal.aborted && !(cause instanceof RequestError))
      return new Error(`${name} stopped. ${errors.trim().split("\n").at(-1) ?? ""}`.trim());

    return new Error(detail && !message.includes(detail) ? `${message} ${detail}` : message, {
      cause,
    });
  };

  const starting = setTimeout(() => void close(), startupMs);

  const initialize = async (): Promise<AgentConnection> => {
    const initialized = decodeInitialized(
      await connection.agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: "chef", title: "Chef", version: "1" },
        clientCapabilities: {
          session: { cursors: {}, notices: {}, compaction: {}, configOptions: {} },
        },
      }),
    );

    if (initialized.protocolVersion !== PROTOCOL_VERSION)
      throw new Error(`${name} speaks another version of the Agent Client Protocol.`);

    const offered = initialized.agentCapabilities;
    const sessions = offered?.sessionCapabilities;

    return {
      agent: connection.agent,
      closed: connection.signal,
      failure,
      close,
      capabilities: {
        fork: Boolean(sessions?.fork),
        options: Boolean(sessions?.options),
        quota: Boolean(offered?.quota),
        resume: Boolean(sessions?.resume),
        load: offered?.loadSession === true,
        steering: initialized._meta?.steering?.supported === true,
        systemPrompt: Boolean(sessions?.systemPrompt),
      },
    };
  };

  return initialize()
    .catch(async (cause: unknown) => {
      const reported = failure(cause);

      await close();

      throw reported;
    })
    .finally(() => clearTimeout(starting));
}

export interface SelectOption {
  readonly id: string;
  readonly category: string | undefined;
  readonly current: string;
  readonly values: ReadonlyArray<{
    readonly value: string;
    readonly name: string;
    readonly description: string | undefined;
  }>;
}

export const legacyModels = "legacy-models";

const decodeLegacyModels = Schema.decodeUnknownOption(
  Schema.Struct({
    models: Schema.Struct({
      currentModelId: Schema.String,
      availableModels: Schema.Array(
        Schema.Struct({
          modelId: Schema.String,
          name: Schema.String,
          description: Schema.optional(Schema.NullOr(Schema.String)),
        }),
      ),
    }),
  }),
);

export const sessionOptions = (opened: {
  readonly configOptions?: ReadonlyArray<SessionConfigOption> | null | undefined;
}): SelectOption[] => {
  const options = selectOptions(opened.configOptions);

  if (options.some(({ id, category }) => category === "model" || id === "model")) return options;

  return [
    ...options,
    ...Option.match(decodeLegacyModels(opened), {
      onNone: () => [],
      onSome: ({ models }) => [
        {
          id: legacyModels,
          category: "model",
          current: models.currentModelId,
          values: models.availableModels.map(({ modelId, name, description }) => ({
            value: modelId,
            name,
            description: description ?? undefined,
          })),
        },
      ],
    }),
  ];
};

export const selectOptions = (
  options: ReadonlyArray<SessionConfigOption> | null | undefined,
): SelectOption[] =>
  (options ?? []).flatMap((option) =>
    option.type === "select"
      ? [
          {
            id: option.id,
            category: option.category ?? undefined,
            current: option.currentValue,
            values: option.options
              .flatMap((item) => (Predicate.hasProperty(item, "options") ? item.options : [item]))
              .map(({ value, name, description }) => ({
                value,
                name,
                description: description ?? undefined,
              })),
          },
        ]
      : [],
  );
