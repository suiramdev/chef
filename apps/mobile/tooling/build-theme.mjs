import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "../../..");
export const themeFile = path.resolve(import.meta.dirname, "../src/lib/theme-colors.ts");

const tokens = {
  background: "--background",
  foreground: "--foreground",
  card: "--card",
  raised: "--surface-4",
  muted: "--muted",
  mutedForeground: "--muted-foreground",
  border: "--border",
  input: "--input",
  active: "--active",
  hover: "--hover",
  selected: "--selected",
  accent: "--fluid-accent",
  primary: "--primary",
  primaryForeground: "--primary-foreground",
  destructive: "--destructive",
  success: "--success",
  warning: "--warning",
  info: "--info",
  added: "--diff-added-foreground",
  removed: "--diff-removed-foreground",
  modified: "--diff-modified-foreground",
  chart1: "--chart-1",
  chart2: "--chart-2",
  chart3: "--chart-3",
  chart4: "--chart-4",
  chart5: "--chart-5",
  heat0: "--chart-ramp-0",
  heat1: "--chart-ramp-1",
  heat2: "--chart-ramp-2",
  heat3: "--chart-ramp-3",
  heat4: "--chart-ramp-4",
};

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function rgbToOklab([r, g, b]) {
  const [lr, lg, lb] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, toGamma(Math.max(0, c)))));
}

function splitTop(text) {
  const parts = [];
  let depth = 0;
  let current = "";

  for (const char of text) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;

    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += char;
  }

  return [...parts, current.trim()];
}

function parse(value, scope) {
  const text = value.trim();
  const variable = /^var\((--[\w-]+)\)$/.exec(text);

  if (variable) {
    const next = scope[variable[1]];

    if (next === undefined) throw new Error(`${variable[1]} has no value`);

    return parse(next, scope);
  }

  if (text === "transparent") return { rgb: null, alpha: 0 };

  const hex = /^#([0-9a-f]{6})$/i.exec(text);

  if (hex)
    return {
      rgb: [0, 2, 4].map((at) => Number.parseInt(hex[1].slice(at, at + 2), 16) / 255),
      alpha: 1,
    };

  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)$/.exec(text);

  if (rgb)
    return {
      rgb: [rgb[1], rgb[2], rgb[3]].map((channel) => Number(channel) / 255),
      alpha: rgb[4] === undefined ? 1 : Number(rgb[4]),
    };

  const oklch = /^oklch\(([\d.]+)%? ([\d.]+) ([\d.]+)\)$/.exec(text);

  if (oklch) {
    const [L, C, h] = [Number(oklch[1]) / 100, Number(oklch[2]), Number(oklch[3])];
    const angle = (h * Math.PI) / 180;

    return { rgb: oklabToRgb([L, C * Math.cos(angle), C * Math.sin(angle)]), alpha: 1 };
  }

  const mix = /^color-mix\(in oklab, ?(.+)\)$/s.exec(text);

  if (mix) {
    const [first, second] = splitTop(mix[1]);
    const [, color, percent] = /^(.*) ([\d.]+)%$/s.exec(first);
    const weight = Number(percent) / 100;
    const left = parse(color, scope);
    const right = parse(second, scope);
    const alpha = left.alpha * weight + right.alpha * (1 - weight);

    if (right.rgb === null) return { rgb: left.rgb, alpha };
    const [a, b] = [rgbToOklab(left.rgb), rgbToOklab(right.rgb)];

    return { rgb: oklabToRgb(a.map((v, n) => v * weight + b[n] * (1 - weight))), alpha };
  }

  throw new Error(`Can't read the color ${text}`);
}

function print({ rgb, alpha }) {
  const channels = rgb.map((channel) => Math.round(channel * 255));

  return alpha === 1
    ? `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`
    : `rgba(${channels.join(", ")}, ${Number(alpha.toFixed(3))})`;
}

function declarations(css, selector) {
  const found = {};
  const blocks = css.matchAll(/(?:^|\n)([^{}\n@][^{}]*?)\{([^{}]*)\}/g);

  for (const [, names, body] of blocks) {
    if (!names.split(",").some((name) => name.trim() === selector)) continue;

    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) found[name] = value;
  }

  return found;
}

export function buildTheme() {
  const css = readFileSync(path.join(root, "packages/ui/src/styles/globals.css"), "utf8");
  const tailwind = readFileSync(require.resolve("tailwindcss/theme.css"), "utf8");
  const palette = Object.fromEntries(
    [...tailwind.matchAll(/(--color-[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]),
  );

  const light = { ...palette, ...declarations(css, ":root") };
  const dark = { ...light, ...declarations(css, ".dark") };
  const block = (scope) =>
    Object.entries(tokens)
      .map(([name, token]) => `    ${name}: "${print(parse(scope[token], scope))}",`)
      .join("\n");

  return `export const themeColors = {
  light: {
${block(light)}
  },
  dark: {
${block(dark)}
  },
} as const;
`;
}

if (process.argv[1] === import.meta.filename) writeFileSync(themeFile, buildTheme());
