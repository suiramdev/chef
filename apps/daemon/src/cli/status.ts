import { createConnection } from "node:net";

import {
  type Command,
  type HelloCommand,
  type HelloReply,
  protocolVersion,
  type RemoteListener,
  decodeResponse,
  type Response,
} from "@chef/protocol";
import { Option, Schema } from "effect";
import WebSocket from "ws";

import { daemonVersion } from "../shared/version";

const decodeId = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }));
const timeoutMs = 5_000;

export type DaemonStatus = Omit<HelloReply, "id" | "type"> & { readonly listener: RemoteListener };

export class DaemonUnreachable extends Error {
  override readonly name = "DaemonUnreachable";
}

async function requestStatus(socketPath: string): Promise<DaemonStatus> {
  const socket = new WebSocket("ws://localhost/", {
    createConnection: () => createConnection(socketPath),
  });

  const pending = new Map<string, PromiseWithResolvers<Response>>();
  const closed = Promise.withResolvers<never>();
  void closed.promise.catch(() => undefined);

  socket.on("message", (data) => {
    const message: unknown = JSON.parse(data.toString());
    const id = Option.getOrUndefined(decodeId(message))?.id;
    const reply = id === undefined ? undefined : pending.get(id);

    if (!reply || id === undefined) return;
    pending.delete(id);
    reply.resolve(decodeResponse(message));
  });

  socket.on("error", (cause) =>
    closed.reject(new DaemonUnreachable(`No Chef daemon answers on ${socketPath}`, { cause })),
  );

  socket.on("close", () =>
    closed.reject(new DaemonUnreachable("The Chef daemon closed the connection")),
  );

  const request = (command: Command | HelloCommand): Promise<Response> => {
    const id = `status-${pending.size + 1}`;
    const reply = Promise.withResolvers<Response>();
    pending.set(id, reply);
    socket.send(JSON.stringify({ id, command }));

    return Promise.race([reply.promise, closed.promise]);
  };

  const timer = setTimeout(
    () => closed.reject(new DaemonUnreachable(`The Chef daemon on ${socketPath} didn't answer`)),
    timeoutMs,
  );

  const exchange = async (): Promise<DaemonStatus> => {
    await Promise.race([new Promise((resolve) => socket.once("open", resolve)), closed.promise]);

    const hello = await request({
      type: "hello",
      protocolVersion,
      client: { kind: "cli", version: daemonVersion },
    });

    if (hello.type !== "hello")
      throw new DaemonUnreachable(`The Chef daemon refused hello: ${JSON.stringify(hello)}`);

    const listener = await request({ type: "remote-listener" });

    if (listener.type !== "remote-listener")
      throw new DaemonUnreachable(
        `The Chef daemon refused remote-listener: ${JSON.stringify(listener)}`,
      );

    const { id: _id, type: _type, ...environment } = hello;

    return { ...environment, listener: listener.listener };
  };

  return exchange().finally(() => {
    clearTimeout(timer);
    socket.removeAllListeners("close");
    socket.terminate();
  });
}

export function formatStatus(status: DaemonStatus): string {
  const { listener } = status;
  const listening =
    listener.state === "off"
      ? "off (local socket only)"
      : `${listener.state} on ${listener.host}:${listener.port}${listener.source === "env" ? " (from CHEF_DAEMON_TCP or --listen)" : ""}`;

  return [
    `Chef daemon ${status.daemonVersion} (protocol ${status.protocolVersion})`,
    `  environment: ${status.environmentId}`,
    `  machine:     ${status.machine.name} (${status.machine.platform})`,
    `  managed:     ${status.managed ? "yes (supervised by a service)" : "no"}`,
    `  listener:    ${listening}`,
    ...(listener.url ? [`  url:         ${listener.url}`] : []),
  ].join("\n");
}

export function printStatus(socketPath: string, json: boolean): Promise<number> {
  return requestStatus(socketPath).then(
    (status) => {
      console.log(json ? JSON.stringify(status, null, 2) : formatStatus(status));

      return 0;
    },
    (cause: unknown) => {
      if (!(cause instanceof DaemonUnreachable)) throw cause;

      if (json) console.log(JSON.stringify({ running: false, socket: socketPath }));
      console.error(cause.message);

      return 1;
    },
  );
}
