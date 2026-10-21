import { Readable, Writable } from "node:stream";

import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type AnyMessage,
  type ClientCapabilities,
  type ClientConnection,
  type InitializeResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { Duration, Effect, Option, Schema } from "effect";

import { attempt, isSystemError } from "../../errors";
import { EngineProtocolError, EngineUnavailable } from "../Engine";
import {
  EngineCrashed,
  type EngineProcess,
  type EngineProcessGroup,
  type EngineSpawnOptions,
} from "../EngineProcess";
import type { AcpPreset } from "./AcpPresets";
import { SessionNotification } from "./AcpUpdates";

// SAFETY: Chef serves no file system or terminal to the agent, so the agent stays on its own tools, which ask through session/request_permission.
const clientCapabilities: ClientCapabilities = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
};

const exitGrace = Duration.seconds(2);
const messageLimit = 2048;

export interface AcpHandlers {
  readonly update: (notification: SessionNotification) => void;
  readonly permission: (
    params: RequestPermissionRequest,
    signal: AbortSignal,
  ) => Promise<RequestPermissionResponse>;
}

export interface AcpAgent {
  readonly preset: AcpPreset;
  readonly engine: EngineProcess;
  readonly connection: ClientConnection;
  readonly failure: (cause: unknown) => Effect.Effect<Error>;
}

const decodeText = Schema.decodeUnknownOption(Schema.NonEmptyString);
const decodeDetails = Schema.decodeUnknownOption(Schema.Struct({ details: Schema.NonEmptyString }));

const isSessionUpdate = Schema.is(
  Schema.Struct({ method: Schema.Literal(methods.client.session.update) }),
);

const decodeSessionUpdate = Schema.decodeUnknownOption(
  Schema.Struct({ params: SessionNotification }),
);

const agentMessage = (error: RequestError) =>
  Option.match(
    Option.orElse(decodeText(error.data), () =>
      Option.map(decodeDetails(error.data), ({ details }) => details),
    ),
    {
      onNone: () => error.message,
      onSome: (details) => `${error.message}: ${details}`,
    },
  ).slice(0, messageLimit);

export function connectAgent(
  processes: EngineProcessGroup,
  preset: AcpPreset,
  spawn: Omit<EngineSpawnOptions, "stripGitEnvironment">,
  handlers: AcpHandlers,
): AcpAgent {
  const engine = processes.spawn({ ...spawn, stripGitEnvironment: true });
  let spawnError: Error | undefined;

  engine.child.once("error", (error) => {
    spawnError = error;
  });

  const wire = ndJsonStream(
    Writable.toWeb(engine.child.stdin),
    Readable.toWeb(engine.child.stdout),
  );

  // SAFETY: the SDK doesn't await a notification's handler before settling a later response, and its strict schema rejects update variants newer than it. Chef reads session/update off the wire first, so updates keep agent order ahead of the prompt response and unknown variants are just skipped.
  const observed = wire.readable.pipeThrough(
    new TransformStream<AnyMessage, AnyMessage>({
      transform: (message, controller) => {
        if (!isSessionUpdate(message)) return controller.enqueue(message);

        Option.map(decodeSessionUpdate(message), ({ params }) => handlers.update(params));
      },
    }),
  );

  const connection = client({ name: "chef" })
    .onRequest(methods.client.session.requestPermission, ({ params, signal }) =>
      handlers.permission(params, signal),
    )
    .connect({ writable: wire.writable, readable: observed });

  const failure = (cause: unknown): Effect.Effect<Error> =>
    Effect.gen(function* () {
      if (!connection.signal.aborted && cause instanceof RequestError)
        return new Error(`${preset.displayName}: ${agentMessage(cause)}`);

      const exit = yield* Effect.timeoutOption(engine.exit, exitGrace);

      // SAFETY: a spawn error can reach Chef after the closed pipes, so it is read only once the process has ended.
      if (spawnError)
        return new Error(
          `Chef couldn't start ${preset.displayName} (${isSystemError(spawnError) ? spawnError.code : spawnError.message}).`,
        );

      if (Option.isNone(exit))
        return new Error(`${preset.displayName} closed its ACP connection unexpectedly.`);

      if (exit.value.exitCode === 0)
        return new Error(`${preset.displayName} exited before answering Chef.`);

      return new EngineCrashed({ ...exit.value, stderrTail: engine.stderrTail() });
    });

  return { preset, engine, connection, failure };
}

export const request = <A>(agent: AcpAgent, send: () => Promise<A>): Effect.Effect<A, Error> =>
  attempt(send).pipe(Effect.catch((cause) => Effect.flip(agent.failure(cause))));

export const initialize = (
  agent: AcpAgent,
  timeout: Duration.Duration,
): Effect.Effect<InitializeResponse, EngineUnavailable | EngineProtocolError> =>
  request(agent, () =>
    agent.connection.agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientCapabilities,
    }),
  ).pipe(
    Effect.mapError(
      (error) =>
        new EngineUnavailable({
          message: `${agent.preset.displayName} didn't answer the ACP handshake. ${error.message}`,
        }),
    ),
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () =>
        Effect.fail(
          new EngineUnavailable({
            message: `${agent.preset.displayName} didn't answer the ACP handshake within ${Duration.format(timeout)}.`,
          }),
        ),
    }),
    Effect.filterOrFail(
      (response) => response.protocolVersion === PROTOCOL_VERSION,
      (response) =>
        new EngineProtocolError({
          message: `${agent.preset.displayName} speaks ACP version ${response.protocolVersion}; Chef supports version ${PROTOCOL_VERSION}.`,
        }),
    ),
  );
