import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { chmod, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";

import { expect } from "@playwright/test";
import { Schema } from "effect";
import WebSocket from "ws";

const Targets = Schema.Array(Schema.Struct({ webSocketDebuggerUrl: Schema.String }));

const Message = Schema.Struct({
  id: Schema.optional(Schema.Number),
  method: Schema.optional(Schema.String),
  params: Schema.optional(Schema.Unknown),
  result: Schema.optional(Schema.Unknown),
  error: Schema.optional(Schema.Struct({ message: Schema.String })),
});

const Evaluated = Schema.Struct({
  result: Schema.Struct({ value: Schema.optional(Schema.Unknown) }),
});

const Chunk = Schema.Struct({ chunk: Schema.String });

type Message = typeof Message.Type;

type Params = Record<string, string | number | boolean>;

export async function freePort(): Promise<number> {
  const server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // SAFETY: a TCP server listening on 127.0.0.1 reports an AddressInfo, never a pipe name.
  const { port } = server.address() as AddressInfo;
  const closed = once(server, "close");

  server.close();
  await closed;

  return port;
}

export async function inspectedNode(directory: string, port: number): Promise<string> {
  const wrapper = path.join(directory, "node-inspected.sh");

  await writeFile(
    wrapper,
    `#!/bin/sh\nexec "${process.execPath}" --inspect=127.0.0.1:${port} "$@" >> "${path.join(directory, "daemon.log")}" 2>&1\n`,
  );

  await chmod(wrapper, 0o755);

  return wrapper;
}

export class NodeInspector {
  private next = 1;
  private readonly pending = new Map<
    number,
    { resolve: (message: Message) => void; reject: (cause: Error) => void }
  >();

  private readonly listeners = new Map<string, (message: Message) => void>();

  private constructor(private readonly socket: WebSocket) {
    socket.on("message", (data) => {
      const message = Schema.decodeUnknownSync(Schema.fromJsonString(Message))(data.toString());

      if (message.id !== undefined) {
        const waiting = this.pending.get(message.id);

        this.pending.delete(message.id);

        if (message.error) waiting?.reject(new Error(message.error.message));
        else waiting?.resolve(message);

        return;
      }

      if (message.method) this.listeners.get(message.method)?.(message);
    });
  }

  static async connect(port: number): Promise<NodeInspector> {
    let url = "";

    await expect
      .poll(
        async () => {
          const targets = await fetch(`http://127.0.0.1:${port}/json/list`)
            .then((response) => response.json())
            .then((body) => Schema.decodeUnknownSync(Targets)(body))
            .catch(() => []);

          url = targets[0]?.webSocketDebuggerUrl ?? "";

          return url;
        },
        { timeout: 30_000, message: "The inspected daemon must expose its inspector" },
      )
      .not.toBe("");

    const socket = new WebSocket(url);

    await once(socket, "open");

    return new NodeInspector(socket);
  }

  send(method: string, params: Params = {}): Promise<Message> {
    const id = this.next++;
    const { promise, resolve, reject } = Promise.withResolvers<Message>();

    this.pending.set(id, { resolve, reject });
    this.socket.send(JSON.stringify({ id, method, params }));

    return promise;
  }

  async evaluate<A, I>(expression: string, schema: Schema.Codec<A, I>): Promise<A> {
    const reply = Schema.decodeUnknownSync(Evaluated)(
      (await this.send("Runtime.evaluate", { expression, returnByValue: true })).result,
    );

    return Schema.decodeUnknownSync(schema)(reply.result.value);
  }

  async heapSnapshot(destination: string): Promise<void> {
    const file = createWriteStream(destination);

    this.listeners.set("HeapProfiler.addHeapSnapshotChunk", (message) => {
      file.write(Schema.decodeUnknownSync(Chunk)(message.params).chunk);
    });

    await this.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false }).finally(
      async () => {
        this.listeners.delete("HeapProfiler.addHeapSnapshotChunk");
        const finished = once(file, "finish");

        file.end();
        await finished;
      },
    );
  }

  close(): void {
    this.socket.close();
  }
}
