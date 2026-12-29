import type { TargetKind } from "./targets";

export interface FoundTarget {
  readonly target: string;
  readonly call: "component" | "element" | "press" | "function" | "operation" | null;
}

export interface CodeScan {
  readonly targets: ReadonlyArray<FoundTarget>;
  readonly unreadable: ReadonlyArray<string>;
}

const address =
  /(?:\.\s*(component|element|press|function)\s*\(\s*)?(["'`])((?:desktop|ui|runtime|avatars|daemon):(?:\\[^]|(?!\2)[^\\\n#])+#(?:\\[^]|(?!\2)[^\\\n])+)\2/g;

const operation = /\.\s*operation\s*\(\s*(["'`])([\w.-]+)\1/g;

const escapes: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

const unescaped = (text: string) =>
  text.replace(
    /\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|([^]))/gi,
    (_all, point?: string, unit?: string, byte?: string, character = "") => {
      const code = point ?? unit ?? byte;

      return code === undefined
        ? (escapes[character] ?? character)
        : String.fromCodePoint(Number.parseInt(code, 16));
    },
  );

const calls = ["component", "element", "press", "function"] as const;

export const callKind = (call: FoundTarget["call"]): TargetKind | undefined =>
  call === "component" || call === "function"
    ? "function"
    : call === "element" || call === "press"
      ? "element"
      : undefined;

export function scanCode(code: string): CodeScan {
  const found: FoundTarget[] = [];
  const unreadable = new Set<string>();

  for (const [, name, quote, text = ""] of code.matchAll(address)) {
    const target = unescaped(text);

    if (quote === "`" && /(?<!\\)\$\{/.test(text)) unreadable.add(target);
    else found.push({ target, call: calls.find((item) => item === name) ?? null });
  }

  for (const [, , target = ""] of code.matchAll(operation))
    found.push({ target, call: "operation" });

  const called = new Set(found.flatMap(({ target, call }) => (call === null ? [] : [target])));

  const targets = new Map(
    found
      .filter(({ target, call }) => call !== null || !called.has(target))
      .map((item) => [`${item.call} ${item.target}`, item]),
  );

  return { targets: [...targets.values()], unreadable: [...unreadable] };
}
