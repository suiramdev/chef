import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { promisify } from "node:util";

import { expect } from "@playwright/test";
import type { Page } from "playwright";

export async function writePlugin(
  directory: string,
  { id, name, app }: { id: string; name: string; app: string },
): Promise<string> {
  const folder = path.join(directory, id);

  await mkdir(path.join(folder, "dist"), { recursive: true });
  await writeFile(
    path.join(folder, "package.json"),
    JSON.stringify({
      name: `chef-${id}`,
      version: "1.0.0",
      chef: { id, name, sdk: "^0.1.0", app: "dist/app.js" },
    }),
  );

  await writeFile(path.join(folder, "dist", "app.js"), app);

  return folder;
}

export async function install(window: Page, source: string, name: string) {
  await window.getByRole("button", { name: "Add plug-in", exact: true }).first().click();
  await window.getByLabel("Source", { exact: true }).fill(source);
  await window.getByRole("button", { name: "Install", exact: true }).click();

  await expect(window.getByRole("switch", { name: `Enable ${name}`, exact: true })).toBeChecked({
    timeout: 20_000,
  });
}

export async function withRegistry(
  name: string,
  folder: string,
  run: (address: string) => Promise<void>,
): Promise<void> {
  const packed = path.join(folder, "packed");

  await mkdir(packed);
  await promisify(execFile)("npm", ["pack", "--pack-destination", packed], {
    cwd: folder,
    shell: process.platform === "win32",
  });

  const tarball = await readFile(path.join(packed, `${name}-1.0.0.tgz`));
  const server = createServer((incoming, response) => {
    const address = `http://${incoming.headers.host}`;

    if (incoming.url?.endsWith(".tgz")) response.end(tarball);
    else if (incoming.url === `/${name}`)
      response.setHeader("content-type", "application/json").end(
        JSON.stringify({
          name,
          "dist-tags": { latest: "1.0.0" },
          versions: {
            "1.0.0": {
              name,
              version: "1.0.0",
              dist: {
                tarball: `${address}/${name}/-/${name}-1.0.0.tgz`,
                integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
              },
            },
          },
        }),
      );
    else response.writeHead(404).end("{}");
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  // SAFETY: a TCP server that listens always has an AddressInfo.
  const { port } = server.address() as AddressInfo;

  try {
    await run(`http://127.0.0.1:${port}/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
