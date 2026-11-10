type Part =
  | { kind: "text"; value: string }
  | { kind: "var"; name: string; guarded: boolean }
  | { kind: "subst"; script: Script };

export interface Word {
  parts: Part[];
}

export interface Command {
  words: Word[];
  outputs: Word[];
  pipeline: number;
  depth: number;
}

export interface Script {
  commands: Command[];
}

class Unparsable extends Error {}

export class ShellParser {
  private index = 0;
  private pipeline = 0;

  constructor(private readonly source: string) {}

  static parse(source: string): Script | null {
    try {
      const parser = new ShellParser(source);
      const script = parser.script(null);

      return parser.index >= source.length ? script : null;
    } catch (cause) {
      if (cause instanceof Unparsable) return null;
      throw cause;
    }
  }

  private script(terminator: ")" | null): Script {
    const commands: Command[] = [];
    const heredocs: string[] = [];
    let depth = 0;
    let command: Command = this.command(0);
    let word: Word | null = null;
    let redirect: "in" | "out" | null = null;

    const endWord = () => {
      if (word === null) return;
      if (redirect === "out") command.outputs.push(word);
      else if (redirect === null) command.words.push(word);

      redirect = null;
      word = null;
    };

    const endCommand = (sameStage: boolean) => {
      endWord();

      if (command.words.length || command.outputs.length) commands.push(command);
      if (!sameStage) this.pipeline++;
      command = this.command(depth);
    };

    const text = (value: string) => {
      word ??= { parts: [] };
      word.parts.push({ kind: "text", value });
    };

    const source = this.source;

    while (this.index < source.length) {
      const character = source[this.index]!;
      const next = source[this.index + 1];

      if (character === " " || character === "\t") {
        endWord();
        this.index++;
      } else if (character === "\n" || character === ";") {
        endCommand(false);
        this.index++;

        if (character === "\n") this.skipHeredocs(heredocs);
      } else if (character === "&") {
        if (next === ">") {
          endWord();
          redirect = "out";
          this.index += source[this.index + 2] === ">" ? 3 : 2;
        } else {
          endCommand(false);
          this.index += next === "&" ? 2 : 1;
        }
      } else if (character === "|") {
        endCommand(next !== "|");
        this.index += next === "|" || next === "&" ? 2 : 1;
      } else if (character === "(") {
        endCommand(false);
        depth++;
        this.index++;
      } else if (character === ")") {
        if (depth === 0) {
          if (terminator !== ")") throw new Unparsable();
          endCommand(false);
          this.index++;

          return { commands };
        }

        endCommand(false);
        depth--;
        this.index++;
      } else if ((character === "{" || character === "}") && word === null && this.separated()) {
        endCommand(false);
        this.index++;
      } else if (character === "#" && word === null) {
        while (this.index < source.length && source[this.index] !== "\n") this.index++;
      } else if (character === "'") {
        const end = source.indexOf("'", this.index + 1);

        if (end === -1) throw new Unparsable();
        text(source.slice(this.index + 1, end));
        this.index = end + 1;
      } else if (character === '"') {
        word ??= { parts: [] };
        this.doubleQuoted(word);
      } else if (character === "\\") {
        if (next === undefined) throw new Unparsable();
        if (next !== "\n") text(next);
        this.index += 2;
      } else if (character === "$") {
        word ??= { parts: [] };
        this.dollar(word);
      } else if (character === "`") {
        word ??= { parts: [] };
        word.parts.push({ kind: "subst", script: this.backtick() });
      } else if ((character === "<" || character === ">") && next === "(") {
        endWord();
        this.index += 2;
        command.words.push({ parts: [{ kind: "subst", script: this.script(")") }] });
      } else if (character === "<" || character === ">") {
        const descriptor: Word | null = word;

        if (
          descriptor !== null &&
          descriptor.parts.every((part) => part.kind === "text" && /^\d*$/.test(part.value))
        )
          word = null;

        endWord();

        if (character === "<" && next === "<" && source[this.index + 2] !== "<") {
          this.index += source[this.index + 2] === "-" ? 3 : 2;
          heredocs.push(this.heredocDelimiter());

          continue;
        }

        // SAFETY: `2>&1`, `>&2` and `3<&-` duplicate or close a descriptor and write no file; `>&file` still names an output.
        const duplicate = /[<>]&(?:\d+|-)(?=$|[\s;&|()<>])/y;

        duplicate.lastIndex = this.index;

        if (duplicate.test(source)) {
          this.index = duplicate.lastIndex;

          continue;
        }

        redirect = character === ">" ? "out" : "in";
        this.index++;

        while (this.index < source.length && /[<>&|]/.test(source[this.index]!)) this.index++;
      } else {
        text(character);
        this.index++;
      }
    }

    if (terminator !== null || heredocs.length) throw new Unparsable();
    endCommand(false);

    return { commands };
  }

  private command(depth: number): Command {
    return { words: [], outputs: [], pipeline: this.pipeline, depth };
  }

  private separated(): boolean {
    const after = this.source[this.index + 1];

    return after === undefined || /[\s;]/.test(after);
  }

  private heredocDelimiter(): string {
    while (this.source[this.index] === " " || this.source[this.index] === "\t") this.index++;
    let delimiter = "";

    while (this.index < this.source.length && !/[\s;&|<>()]/.test(this.source[this.index]!)) {
      const character = this.source[this.index]!;

      if (character === "'" || character === '"') {
        const end = this.source.indexOf(character, this.index + 1);

        if (end === -1) throw new Unparsable();
        delimiter += this.source.slice(this.index + 1, end);
        this.index = end + 1;
      } else {
        if (character !== "\\") delimiter += character;
        this.index++;
      }
    }

    if (!delimiter) throw new Unparsable();

    return delimiter;
  }

  // SAFETY: heredoc bodies are data; skipping them keeps commit messages and file contents from reading as commands.
  private skipHeredocs(heredocs: string[]) {
    while (heredocs.length) {
      const delimiter = heredocs.shift()!;

      for (;;) {
        if (this.index >= this.source.length) throw new Unparsable();
        const end = this.source.indexOf("\n", this.index);
        const line = this.source.slice(this.index, end === -1 ? undefined : end);
        this.index = end === -1 ? this.source.length : end + 1;

        if (line.replace(/^\t+/, "") === delimiter) break;
      }
    }
  }

  private doubleQuoted(word: Word) {
    const source = this.source;
    this.index++;

    while (this.index < source.length) {
      const character = source[this.index]!;

      if (character === '"') {
        this.index++;
        word.parts.push({ kind: "text", value: "" });

        return;
      }

      if (character === "\\") {
        const next = source[this.index + 1];

        if (next === undefined) throw new Unparsable();
        word.parts.push({ kind: "text", value: /[$`"\\]/.test(next) ? next : `\\${next}` });
        this.index += 2;
      } else if (character === "$") this.dollar(word);
      else if (character === "`") word.parts.push({ kind: "subst", script: this.backtick() });
      else {
        word.parts.push({ kind: "text", value: character });
        this.index++;
      }
    }

    throw new Unparsable();
  }

  private dollar(word: Word) {
    const source = this.source;
    const next = source[this.index + 1];

    if (next === "(") {
      this.index += 2;
      word.parts.push({ kind: "subst", script: this.script(")") });
    } else if (next === "{") {
      const end = source.indexOf("}", this.index + 2);

      if (end === -1) throw new Unparsable();
      const body = source.slice(this.index + 2, end);
      const name = /^[#!]?(\w+|[@*#?$!-])/.exec(body)?.[1] ?? "";

      word.parts.push({ kind: "var", name, guarded: /^\w+:?[?]/.test(body) });
      this.index = end + 1;
    } else if (next !== undefined && /[A-Za-z_]/.test(next)) {
      const name = /^\w+/.exec(source.slice(this.index + 1))![0];

      word.parts.push({ kind: "var", name, guarded: false });
      this.index += name.length + 1;
    } else if (next !== undefined && /[@*#?$!0-9-]/.test(next)) {
      word.parts.push({ kind: "var", name: next, guarded: false });
      this.index += 2;
    } else {
      word.parts.push({ kind: "text", value: "$" });
      this.index++;
    }
  }

  private backtick(): Script {
    let end = this.index + 1;

    while (end < this.source.length && this.source[end] !== "`")
      end += this.source[end] === "\\" ? 2 : 1;

    if (end >= this.source.length) throw new Unparsable();
    const inner = ShellParser.parse(this.source.slice(this.index + 1, end).replace(/\\`/g, "`"));

    if (!inner) throw new Unparsable();
    this.index = end + 1;

    return inner;
  }
}
