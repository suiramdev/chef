import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

import { Effect, Option, Schema } from "effect";

import { attempt } from "../../errors";
import { installationDirectories } from "../../harnesses";
import { EngineProtocolError, EngineUnavailable } from "../Engine";
import { connectPi, type PiConnection } from "./PiRpc";

const execute = promisify(execFile);

export const supportedPiVersions = ">=1.3.0 <2.0.0";

export interface PiInstallation {
  readonly executable: string;
  readonly version: string;
}

export type PiAuthStatus =
  | { readonly state: "configured"; readonly providers: ReadonlyArray<string> }
  | { readonly state: "missing" }
  | { readonly state: "unknown"; readonly reason: string };

export interface PiModel {
  readonly id: string;
  readonly name: string;
  readonly provider: string;
  readonly effortLevels: ReadonlyArray<string>;
  readonly images: boolean;
}

export interface PiProbeInput {
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly binaryPath?: string | null;
}

export const PiModels = Schema.Struct({
  models: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.optional(Schema.String),
      provider: Schema.String,
      reasoning: Schema.optional(Schema.Boolean),
      input: Schema.optional(Schema.Array(Schema.String)),
      thinkingLevelMap: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
    }),
  ),
});

export type PiModels = typeof PiModels.Type;

const decodeModels = Schema.decodeUnknownOption(PiModels);

const thinkingLevels = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export function supportedPiVersion(version: string): boolean {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(version);

  if (!match) return false;

  const [major, minor] = [Number(match[1]), Number(match[2])];

  return major === 1 && minor >= 3;
}

export function piModels({ models }: PiModels): ReadonlyArray<PiModel> {
  return models.map((model) => ({
    id: `${model.provider}/${model.id}`,
    name: model.name ?? model.id,
    provider: model.provider,
    effortLevels: model.reasoning
      ? thinkingLevels.filter((level) => {
          const mapped = model.thinkingLevelMap?.[level];

          return (
            mapped !== null && (level === "xhigh" || level === "max" ? mapped !== undefined : true)
          );
        })
      : [],
    images: model.input?.includes("image") ?? false,
  }));
}

function candidates(input: PiProbeInput): string[] {
  const configured = input.binaryPath?.trim() || "pi";

  if (configured === "~" || configured.startsWith("~/"))
    return [join(homedir(), configured.slice(1))];

  if (isAbsolute(configured) || configured.includes("/")) return [resolve(configured)];

  return installationDirectories(input.environment.PATH).map((directory) =>
    join(directory, configured),
  );
}

const probe = <A, E>(
  installation: PiInstallation,
  input: PiProbeInput,
  use: (connection: PiConnection) => Effect.Effect<A, E>,
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const connection = yield* connectPi({
        executable: installation.executable,
        args: ["--no-session", "--no-approve"],
        cwd: tmpdir(),
        environment: input.environment,
      });

      return yield* use(connection);
    }),
  ).pipe(
    Effect.timeoutOrElse({
      duration: "15 seconds",
      orElse: () => Effect.fail(new EngineProtocolError({ message: "Pi didn't answer in time." })),
    }),
  );

const availableModels = (connection: PiConnection) =>
  connection.request({ type: "get_available_models" }).pipe(
    Effect.mapError((lost) => new EngineProtocolError({ message: lost.message })),
    Effect.flatMap((response) =>
      response.success
        ? Effect.succeed(response.data)
        : Effect.fail(new EngineProtocolError({ message: response.error })),
    ),
    Effect.flatMap((data) =>
      Option.match(Option.map(decodeModels(data), piModels), {
        onNone: () =>
          Effect.fail(
            new EngineProtocolError({ message: "Pi listed its models in an unknown shape." }),
          ),
        onSome: Effect.succeed,
      }),
    ),
  );

export const detectPi = (input: PiProbeInput): Effect.Effect<PiInstallation, EngineUnavailable> =>
  Effect.gen(function* () {
    const environment = {
      ...input.environment,
      PATH: installationDirectories(input.environment.PATH).join(delimiter),
      NO_COLOR: "1",
    };

    let found: PiInstallation | undefined;

    for (const path of candidates(input)) {
      const installation = yield* attempt(async () => {
        const executable = await realpath(path);

        await access(executable, constants.X_OK);

        const { stdout } = await execute(executable, ["--version"], {
          env: environment,
          timeout: 5000,
          maxBuffer: 64 * 1024,
        });

        return { executable, version: stdout.trim().split(/\r?\n/)[0] ?? "" };
      }).pipe(Effect.option);

      if (Option.isSome(installation) && installation.value.version) {
        found = installation.value;

        break;
      }
    }

    if (!found)
      return yield* new EngineUnavailable({
        message: "Pi is not installed in PATH or its usual local installation directories.",
      });

    if (!supportedPiVersion(found.version))
      return yield* new EngineUnavailable({
        message: `Pi ${found.version} is not supported; Chef supports Pi ${supportedPiVersions}.`,
      });

    const installation = found;

    yield* probe(installation, { ...input, environment }, (connection) =>
      connection
        .request({ type: "get_state" })
        .pipe(
          Effect.flatMap((response) =>
            response.success ? Effect.void : Effect.fail(new Error(response.error)),
          ),
        ),
    ).pipe(
      Effect.mapError(
        (cause) =>
          new EngineUnavailable({
            message: `Pi ${installation.version} is installed but didn't answer in --mode rpc. ${cause.message}`,
          }),
      ),
    );

    return installation;
  });

export const piAuthStatus = (
  installation: PiInstallation,
  input: PiProbeInput,
): Effect.Effect<PiAuthStatus> =>
  probe(installation, input, availableModels).pipe(
    Effect.map((models): PiAuthStatus => {
      const providers = [...new Set(models.map((model) => model.provider))];

      return providers.length ? { state: "configured", providers } : { state: "missing" };
    }),
    Effect.catch((error) =>
      Effect.succeed<PiAuthStatus>({ state: "unknown", reason: error.message }),
    ),
  );

export const piModelList = (
  installation: PiInstallation,
  input: PiProbeInput,
): Effect.Effect<ReadonlyArray<PiModel>, EngineProtocolError> =>
  probe(installation, input, availableModels);
