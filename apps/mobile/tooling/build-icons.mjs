import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const stills = path.resolve(path.dirname(require.resolve("@pixilui/icons/package.json")), "still");
const source = path.resolve(import.meta.dirname, "../src");
export const iconsFile = path.join(source, "ui/icon-shapes.ts");

const iconMap = /\{[^{}]*\}(?= as const satisfies Record<[^{};]*IconName>)/g;
const quoted = /["']([a-z0-9]+(?:-[a-z0-9]+)*)["']/g;

function usedIcons() {
  const available = new Set(
    readdirSync(stills)
      .filter((file) => file.endsWith(".svg"))
      .map((file) => file.slice(0, -4)),
  );

  const used = new Set();

  for (const file of readdirSync(source, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || path.join(source, file) === iconsFile) continue;
    const text = readFileSync(path.join(source, file), "utf8");

    const lines = text.split("\n").filter((line) => /icon/i.test(line));

    for (const line of [...lines, ...(text.match(iconMap) ?? [])]) {
      for (const [, name] of line.matchAll(quoted)) if (available.has(name)) used.add(name);
    }
  }

  return [...used].sort();
}

function shape(name) {
  const svg = readFileSync(path.join(stills, `${name}.svg`), "utf8");
  const filled = !/<svg[^>]*stroke="currentColor"/.test(svg);
  const paths = [...svg.matchAll(/<path ([^>]*?)\/?>/g)].map(([, attributes]) => {
    const d = /(?:^| )d="([^"]+)"/.exec(attributes)[1];
    const solid = filled || /fill="currentColor"/.test(attributes);

    return solid ? { d, solid } : { d };
  });

  return paths;
}

export function buildIcons() {
  const entries = usedIcons().map(
    (name) =>
      `  "${name}": [${shape(name)
        .map(({ d, solid }) => `{ d: "${d}"${solid ? ", solid: true" : ""} }`)
        .join(", ")}],`,
  );

  return `export type IconPath = { readonly d: string; readonly solid?: boolean };\n\nexport const iconShapes = {\n${entries.join("\n")}\n} as const satisfies Record<string, ReadonlyArray<IconPath>>;\n`;
}

if (process.argv[1] === import.meta.filename) writeFileSync(iconsFile, buildIcons());
