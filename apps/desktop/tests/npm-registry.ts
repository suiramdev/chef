import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";

export interface NpmRegistry {
  readonly environment: Record<string, string>;
  publish(folder: string): Promise<void>;
}

type Version = { readonly manifest: object; readonly tarball: Buffer };

export async function withNpmRegistry(
  directory: string,
  run: (registry: NpmRegistry) => Promise<void>,
): Promise<void> {
  const packages = new Map<string, Map<string, Version>>();

  const server = createServer(({ headers, url = "" }, response) => {
    const [, name = "", , version = ""] = url.split("/");
    const versions = packages.get(name);

    if (versions === undefined) {
      response.writeHead(404).end("{}");

      return;
    }

    if (version !== "") {
      response.end(versions.get(version.replace(/\.tgz$/, ""))?.tarball);

      return;
    }

    response.setHeader("content-type", "application/json").end(
      JSON.stringify({
        name,
        "dist-tags": { latest: [...versions.keys()].at(-1) },
        versions: Object.fromEntries(
          [...versions].map(([number, { manifest, tarball }]) => [
            number,
            {
              ...manifest,
              dist: {
                tarball: `http://${headers.host}/${name}/-/${number}.tgz`,
                integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
              },
            },
          ]),
        ),
      }),
    );
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  // SAFETY: a TCP server that listens always has an AddressInfo.
  const { port } = server.address() as AddressInfo;

  try {
    await run({
      environment: {
        npm_config_registry: `http://127.0.0.1:${port}/`,
        npm_config_cache: path.join(directory, "npm-cache"),
        npm_config_prefer_online: "true",
      },
      publish: async (folder) => {
        const packed = await mkdtemp(path.join(directory, "packed-"));

        await promisify(execFile)("npm", ["pack", "--pack-destination", packed], {
          cwd: folder,
          shell: process.platform === "win32",
        });

        const manifest = JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));
        const { name, version } = manifest;
        const tarball = await readFile(path.join(packed, `${name}-${version}.tgz`));

        packages.set(
          name,
          new Map([...(packages.get(name) ?? []), [version, { manifest, tarball }]]),
        );
      },
    });
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
