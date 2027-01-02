import { homedir } from "node:os";
import { delimiter, join } from "node:path";

import { shellFolders } from "./shell-path";

export async function toolPath(environment: NodeJS.ProcessEnv): Promise<string> {
  const inherited = environment.PATH ?? "";

  if (environment.CHEF_TOOLS_PATH_ONLY === "1") return inherited;

  const home = homedir();

  return [
    ...new Set([
      ...inherited.split(delimiter).filter(Boolean),
      ...(await shellFolders(environment)),
      join(home, ".local/bin"),
      join(home, ".bun/bin"),
      join(home, ".cargo/bin"),
      join(home, ".npm-global/bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ]),
  ].join(delimiter);
}
