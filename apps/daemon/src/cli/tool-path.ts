import { homedir } from "node:os";
import { delimiter, join } from "node:path";

export function toolPath(environment: NodeJS.ProcessEnv): string {
  const inherited = environment.PATH ?? "";

  if (environment.CHEF_TOOLS_PATH_ONLY === "1") return inherited;

  const home = homedir();

  return [
    ...new Set([
      ...inherited.split(delimiter).filter(Boolean),
      join(home, ".local/bin"),
      join(home, ".bun/bin"),
      join(home, ".cargo/bin"),
      join(home, ".npm-global/bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ]),
  ].join(delimiter);
}
