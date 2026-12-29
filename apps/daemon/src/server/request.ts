import { compatibleProtocol, decodeRequest, type Response } from "@chef/protocol";
import { Cause, Effect, Option, Result, Schema } from "effect";
import { log } from "evlog";
import type { RawData, WebSocket } from "ws";

import { commandAllowed } from "../remote/access";
import { attempt, runPromise } from "../shared/errors";
import type { Connections } from "./connections";
import { failureResponse } from "./error-response";
import { changed, sent, type Exchange } from "./exchange";
import { helloReply } from "./hello";
import { reportError } from "./report-error";
import { route } from "./router";
import type { Services } from "./services";

const RequestId = Schema.Struct({ id: Schema.String });

export function serveConnection(
  services: Services,
  connections: Connections,
  requests: Set<Promise<void>>,
  socket: WebSocket,
): void {
  const { store, remote, broadcast, readSnapshot, shutdown } = services;
  const { listener } = remote;
  const connection = connections.access.get(socket) ?? {
    transport: "tcp",
    scopes: [],
    deviceId: null,
    pairingId: null,
    ip: null,
    client: null,
  };

  const send = connections.sender(socket);

  const handleRequest = (data: RawData, binary: boolean): Promise<void> => {
    const payload: Result.Result<unknown, unknown> = binary
      ? Result.fail(new Error("Binary messages are not supported"))
      : Result.try(() => JSON.parse(data.toString()));

    const id = Result.getSuccess(payload).pipe(
      Option.flatMap(Schema.decodeUnknownOption(RequestId)),
      Option.match({ onNone: () => "", onSome: (request) => request.id }),
    );

    const exchange: Exchange = { id, connection, send };

    const reply = Effect.gen(function* () {
      const request = decodeRequest(yield* Effect.fromResult(payload));
      const command = request.command;

      if (command.type === "hello") {
        const compatible = compatibleProtocol(command.protocolVersion);
        log.info({
          action: "Chef client said hello",
          client: command.client.kind,
          clientVersion: command.client.version,
          compatible,
        });

        if (compatible) {
          connection.client = command.client;
          connection.accepts = new Set(command.accepts);
        }

        const machine = yield* attempt(() => store.machine());
        send(helloReply(id, machine, listener.listening, connection.scopes, process.env));

        return;
      }

      if (connection.transport === "tcp" && connection.client === null) {
        send({
          id,
          type: "error",
          message: "Send hello before any other command.",
          code: "hello-required",
        });

        return;
      }

      if (!commandAllowed(connection, command)) {
        send({
          id,
          type: "error",
          message: `This device isn't allowed to run ${command.type}.`,
          code: "forbidden",
        });

        return;
      }

      const outcome = yield* route(services, exchange, command);

      if (outcome === sent) return;

      const snapshot = yield* attempt(readSnapshot);
      const response: Response =
        outcome === changed
          ? { id, type: "snapshot", snapshot }
          : outcome.created === "project"
            ? { id, type: "project-created", snapshot, projectId: outcome.projectId }
            : { id, type: "draft-created", snapshot, draftId: outcome.draftId };

      send(response);

      if (command.type !== "snapshot") broadcast({ type: "snapshot-changed", snapshot });
    });

    return runPromise(
      reply.pipe(
        Effect.catchCause((failure) =>
          Effect.sync(() => send(failureResponse(id, Cause.squash(failure)))),
        ),
      ),
    );
  };

  socket.on("message", (data, binary) => {
    if (shutdown.aborted || socket.readyState !== socket.OPEN) return;
    const operation = handleRequest(data, binary);
    requests.add(operation);
    void operation.then(
      () => requests.delete(operation),
      (cause: unknown) => {
        requests.delete(operation);
        reportError("request_failed", cause);
      },
    );
  });
}
