import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import type { HarnessId } from "@chef/domain";
import { Effect, Option } from "effect";

import { attempt, runPromise } from "./errors";

const execute = promisify(execFile);

const harnesses = [
  { id: "claude", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "opencode", name: "OpenCode" },
  { id: "amp", name: "Amp" },
] as const;

export interface DiscoveredHarness {
  id: HarnessId;
  name: string;
  available: boolean;
  version: string | null;
  message: string | null;
  executable: string | null;
}

/** The same executable search path is used for discovery and the separate status probe. */
export function installationDirectories(inheritedPath: string | undefined): string[] {
  const home = homedir();

  return [
    ...new Set([
      ...(inheritedPath ?? "")
        .split(delimiter)
        .filter((entry) => entry && !entry.includes("cmux-cli-shims")),
      join(home, ".local/bin"),
      join(home, ".bun/bin"),
      join(home, ".cargo/bin"),
      join(home, ".npm-global/bin"),
      join(home, ".amp/bin"),
      join(home, ".opencode/bin"),
      "/opt/homebrew/bin",
      "/usr/local/bin",
      "/Applications/Codex.app/Contents/Resources",
      "/Applications/Codex.app/Contents/Resources/bin",
      "/Applications/ChatGPT.app/Contents/Resources",
    ]),
  ];
}

/** Discovers actual installations without reading any account's authentication state. */
export function discoverHarnesses(
  ids: readonly HarnessId[],
  inheritedEnvironment: Readonly<Record<string, string | undefined>>,
): Promise<DiscoveredHarness[]> {
  const directories = installationDirectories(inheritedEnvironment.PATH);
  const environment = {
    ...inheritedEnvironment,
    PATH: directories.join(delimiter),
    NO_COLOR: "1",
  };

  return runPromise(
    Effect.forEach(
      harnesses.filter((harness) => ids.includes(harness.id)),
      ({ id, name }) =>
        Effect.gen(function* () {
          let executable: string | null = null;
          let version: string | null = null;

          for (const directory of directories) {
            const installation = yield* attempt(async () => {
              const candidate = await realpath(
                join(directory, process.platform === "win32" ? `${id}.exe` : id),
              );

              await access(candidate, constants.X_OK);

              const { stdout } = await execute(candidate, ["--version"], {
                env: environment,
                timeout: 5000,
                maxBuffer: 64 * 1024,
              });

              return { candidate, version: stdout.trim().split(/\r?\n/)[0] };
            }).pipe(Effect.option);

            if (Option.isNone(installation) || !installation.value.version) continue;
            executable = installation.value.candidate;
            version = installation.value.version;

            break;
          }

          let message: string | null = executable
            ? null
            : `${name} is not installed in PATH or its usual local installation directories.`;

          // Availability describes an executable integration, not just an icon.
          if (executable && id !== "claude" && id !== "codex")
            message = `${name} is installed, but this Chef build has no conversation adapter for it. Use Claude Code or run this CLI in a terminal.`;

          return {
            id,
            name,
            available: executable !== null && (id === "claude" || id === "codex"),
            version,
            message,
            executable,
          };
        }),
      { concurrency: "unbounded" },
    ),
  );
}
