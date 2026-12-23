import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import { createServer } from "vite";

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const library = path.join(desktop, "src/renderer/shared/lib/beasts");

const server = await createServer({
  root: desktop,
  configFile: path.join(desktop, "vite.renderer.config.ts"),
  server: { port: 0 },
  plugins: [
    {
      name: "chef:poster-page",
      configureServer: ({ middlewares }) => {
        middlewares.use("/posters", (_, response) => {
          response.setHeader("content-type", "text/html");
          response.end("<!doctype html><title>Beast posters</title>");
        });
      },
    },
  ],
});

await server.listen();

const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] });

try {
  const page = await browser.newPage();

  await page.goto(`${server.resolvedUrls.local[0]}posters`);
  const posters = await page.evaluate(async () => {
    const { drawPosters } = await import("/tooling/trace-beast-posters.ts");

    return drawPosters();
  });

  const entries = Object.entries(posters)
    .map(
      ([id, { small, large }]) =>
        `  ${id}: {\n    small: "${small}",\n    large: "${large}",\n  },`,
    )
    .join("\n");

  const file = path.join(library, "posters.ts");

  writeFileSync(
    file,
    `import type { AgentAvatarId } from "@chef/domain";\n\nexport const posters: Readonly<\n  Record<AgentAvatarId, { readonly small: string; readonly large: string }>\n> = {\n${entries}\n};\n`,
  );

  execFileSync("bun", ["x", "oxfmt", "-c", "oxfmt.config.mjs", file], {
    cwd: path.resolve(desktop, "../.."),
    stdio: "inherit",
  });
} finally {
  await browser.close();
  await server.close();
}
