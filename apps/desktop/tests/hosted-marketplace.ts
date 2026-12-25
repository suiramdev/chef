import { createHash } from "node:crypto";
import { once } from "node:events";
import { readdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { gzipSync } from "node:zlib";

import { Schema } from "effect";

import { chefCatalog } from "./desktop-fixture";

const decodeAddress = Schema.decodeUnknownSync(Schema.Struct({ port: Schema.Number }));

export async function startHostedMarketplace() {
  const root = path.join(chefCatalog, "marketplace");
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const file = path.join(entry.parentPath, entry.name);

        return {
          path: path.relative(root, file).split(path.sep).join("/"),
          executable: ((await stat(file)).mode & 0o100) !== 0,
          content: (await readFile(file)).toString("base64"),
        };
      }),
  );

  const bundle = gzipSync(JSON.stringify({ schemaVersion: 1, files }));
  const sha256 = createHash("sha256").update(bundle).digest("hex");
  const bundlePath = `marketplace/${sha256}.json.gz`;
  let online = false;

  const server = createServer(({ url }, response) => {
    response.statusCode = online ? 200 : 503;
    response.end(
      online && url === `/${bundlePath}`
        ? bundle
        : JSON.stringify({
            schemaVersion: 1,
            updatedAt: "2030-01-01T00:00:00.000Z",
            bundle: { path: bundlePath, sha256, size: bundle.length },
          }),
    );
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    url: `http://127.0.0.1:${decodeAddress(server.address()).port}/marketplace.json`,
    connect: () => {
      online = true;
    },
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
