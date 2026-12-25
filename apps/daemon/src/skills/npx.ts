import { access } from "node:fs/promises";
import { delimiter, join } from "node:path";

import { execute } from "../forge/cli-tools";

type NpxOptions = {
  readonly cwd?: string;
  readonly timeout: number;
  readonly maxBuffer: number;
  readonly signal?: AbortSignal;
  readonly env: NodeJS.ProcessEnv;
};

async function npxCommand(): Promise<readonly [string, ...string[]]> {
  if (process.platform !== "win32") return ["npx"];

  for (const directory of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const script = join(directory, "node_modules", "npm", "bin", "npx-cli.js");

    const found = await access(script).then(
      () => true,
      () => false,
    );

    if (found) return [process.execPath, script];
  }

  return ["npx"];
}

export async function npx(args: readonly string[], options: NpxOptions) {
  const [command, ...prefix] = await npxCommand();

  return execute(command, [...prefix, ...args], { ...options, encoding: "utf8" });
}
