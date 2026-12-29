import { Predicate, Schema } from "effect";

export interface Secret {
  readonly name: string;
  readonly value: string;
}

export interface RedactedStream {
  readonly write: (data: Buffer) => void;
  readonly end: () => void;
}

export const shortestSecret = 4;

const shortestFragment = 5;

const placeholder = (name: string) => `[hidden: ${name}]`;

function base64Fragments(value: string): string[] {
  const bytes = Buffer.from(value, "utf8");

  return [0, 1, 2].flatMap((offset) => {
    const encoded = Buffer.concat([Buffer.alloc(offset), bytes]).toString("base64");
    const fragment = encoded.slice(
      Math.ceil((offset * 8) / 6),
      Math.floor(((offset + bytes.length) * 8) / 6),
    );

    return fragment.length < shortestFragment
      ? []
      : [fragment, fragment.replaceAll("+", "-").replaceAll("/", "_")];
  });
}

const spellings = (value: string): string[] => [
  value,
  encodeURIComponent(value),
  JSON.stringify(value).slice(1, -1),
  Buffer.from(value, "utf8").toString("hex"),
  Buffer.from(value, "utf8").toString("hex").toUpperCase(),
  ...base64Fragments(value),
];

const isJsonObject = (value: Schema.Json): value is Schema.JsonObject =>
  Predicate.isObject(value) && !Array.isArray(value);

export class Redactor {
  private readonly needles: ReadonlyArray<{ readonly text: string; readonly hidden: string }>;
  private readonly starts: ReadonlySet<string>;

  constructor(secrets: ReadonlyArray<Secret>) {
    const needles = new Map<string, string>();

    for (const { name, value } of secrets)
      for (const spelling of spellings(value))
        if (spelling.length >= shortestSecret)
          needles.set(Buffer.from(spelling, "utf8").toString("latin1"), placeholder(name));

    this.needles = [...needles]
      .map(([text, hidden]) => ({ text, hidden }))
      .toSorted((left, right) => right.text.length - left.text.length);

    this.starts = new Set(this.needles.map(({ text }) => text[0]!));
  }

  get empty(): boolean {
    return this.needles.length === 0;
  }

  text(value: string): string {
    if (this.empty) return value;

    const raw = Buffer.from(value, "utf8").toString("latin1");
    const { hidden } = this.scan(raw, true);

    return hidden === raw ? value : Buffer.from(hidden, "latin1").toString("utf8");
  }

  json(value: Schema.Json): Schema.Json {
    if (Predicate.isString(value)) return this.text(value);
    if (Array.isArray(value)) return value.map((item: Schema.Json) => this.json(item));
    if (!isJsonObject(value)) return value;

    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [this.text(key), this.json(item)]),
    );
  }

  stream(write: (data: Buffer) => void): RedactedStream {
    let pending = "";

    const pass = (final: boolean) => {
      const { hidden, held } = this.scan(pending, final);
      pending = held;

      if (hidden) write(Buffer.from(hidden, "latin1"));
    };

    return {
      write: (data) => {
        if (this.empty) return write(data);
        pending += data.toString("latin1");
        pass(false);
      },
      end: () => pass(true),
    };
  }

  private scan(raw: string, final: boolean): { readonly hidden: string; readonly held: string } {
    let hidden = "";
    let copied = 0;
    let at = 0;

    while (at < raw.length) {
      if (!this.starts.has(raw[at]!)) {
        at += 1;

        continue;
      }

      const rest = raw.length - at;

      if (
        !final &&
        this.needles.some(({ text }) => text.length > rest && text.startsWith(raw.slice(at)))
      )
        return { hidden: hidden + raw.slice(copied, at), held: raw.slice(at) };

      const found = this.needles.find(({ text }) => raw.startsWith(text, at));

      if (found) {
        hidden += raw.slice(copied, at) + found.hidden;
        at += found.text.length;
        copied = at;
      } else at += 1;
    }

    return { hidden: hidden + raw.slice(copied), held: "" };
  }
}
