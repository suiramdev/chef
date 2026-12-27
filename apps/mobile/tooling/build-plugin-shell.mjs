import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const mobile = path.resolve(import.meta.dirname, "..");
const ui = path.resolve(mobile, "../../packages/ui");
const fromUi = createRequire(path.join(ui, "package.json"));
const load = (name) => import(pathToFileURL(fromUi.resolve(name)).href);

const { build } = await load("vite");
const { default: tailwindcss } = await load("@tailwindcss/vite");
const { default: react } = await load("@vitejs/plugin-react");
const manifest = JSON.parse(await readFile(path.join(ui, "package.json"), "utf8"));
const only = process.env.SHELL_ONLY?.split(",");

const modules = Object.keys(manifest.exports)
  .filter((entry) => !entry.endsWith(".css"))
  .filter((entry) => !only || only.includes(entry.split("/").at(-1)));

const virtual = "virtual:chef-ui-modules";

const shared = {
  name: "chef:ui-modules",
  resolveId: (id) => (id === virtual ? `\0${id}` : undefined),
  load: (id) =>
    id === `\0${virtual}`
      ? [
          ...modules.map(
            (entry, index) =>
              `import * as m${index} from ${JSON.stringify(path.join(ui, manifest.exports[entry]))};`,
          ),
          `export default new Map([${modules.map((entry, index) => `[${JSON.stringify(`@chef/ui${entry.slice(1)}`)},m${index}]`).join(",")}]);`,
        ].join("\n")
      : undefined,
};

const result = await build({
  configFile: false,
  root: path.join(mobile, "plugin-shell"),
  logLevel: "warn",
  plugins: [shared, react(), tailwindcss()],
  define: { "process.env.NODE_ENV": '"production"' },
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "@chef/ui/styles.css": path.join(ui, manifest.exports["./styles.css"]),
      "@chef/plugin-sdk/app": path.resolve(mobile, "../../packages/plugin-sdk/src/app.ts"),
    },
  },
  build: {
    write: false,
    target: ["safari16.4", "chrome120"],
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    rollupOptions: {
      input: path.join(mobile, "plugin-shell/main.tsx"),
      output: { inlineDynamicImports: true, format: "iife" },
    },
  },
});

const { output } = Array.isArray(result) ? result[0] : result;
const script = output.find((file) => file.type === "chunk").code;

const css = output
  .filter((file) => file.fileName.endsWith(".css"))
  .map((file) => file.source)
  .join("\n");

const policy = [
  "default-src 'none'",
  "script-src 'nonce-__NONCE__' blob: data:",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "font-src data:",
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
].join("; ");

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover"><style>${css}</style></head><body><div id="root"></div><script nonce="__NONCE__">${script.replaceAll("</script", "<\\/script")}</script></body></html>`;

await mkdir(path.join(mobile, "assets"), { recursive: true });

await writeFile(path.join(mobile, "assets/plugin-shell.html"), html);

const kb = (value) => `${Math.round(Buffer.byteLength(value) / 1024)} kB`;

console.log(
  `plugin-shell.html ${kb(html)} (${Math.round(gzipSync(html).length / 1024)} kB gzipped): JavaScript ${kb(script)}, CSS and fonts ${kb(css)}, ${modules.length} @chef/ui modules`,
);
