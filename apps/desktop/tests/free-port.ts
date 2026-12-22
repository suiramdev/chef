import { once } from "node:events";
import { createServer } from "node:net";

import { Schema } from "effect";

export async function freePort(): Promise<number> {
  const server = createServer();

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }))(
    server.address(),
  );

  server.close();
  await once(server, "close");

  return port;
}
