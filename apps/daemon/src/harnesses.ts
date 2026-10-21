import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, extname, isAbsolute, join, resolve, sep } from "node:path";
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
  { id: "pi", name: "Pi" },
] as const;

export interface DiscoveredHarness {
  id: HarnessId;
  name: string;
  available: boolean;
  version: string | null;
  message: string | null;
  executable: string | null;
}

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
    ]),
  ];
}

function binaryCandidates(binaryPath: string, directories: readonly string[]): string[] {
  const configured = binaryPath.trim();

  if (configured === "~" || configured.startsWith("~/") || configured.startsWith(`~${sep}`))
    return [join(homedir(), configured.slice(1))];

  if (isAbsolute(configured) || configured.includes("/") || configured.includes(sep))
    return [resolve(configured)];

  const name =
    process.platform === "win32" && !extname(configured) ? `${configured}.exe` : configured;

  return directories.map((directory) => join(directory, name));
}

function missingHarnessMessage(name: string, binaryPath: string | null): string {
  return binaryPath === null
    ? `${name} is not installed in PATH or its usual local installation directories.`
    : `${name} was not found at ${binaryPath.trim()}. Check this account's binary path in Provider settings.`;
}

export function discoverHarness(
  id: HarnessId,
  inheritedEnvironment: Readonly<Record<string, string | undefined>>,
  binaryPath: string | null,
): Promise<DiscoveredHarness> {
  const directories = installationDirectories(inheritedEnvironment.PATH);
  const environment = {
    ...inheritedEnvironment,
    PATH: directories.join(delimiter),
    NO_COLOR: "1",
  };

  const name = harnesses.find((harness) => harness.id === id)?.name ?? id;

  return runPromise(
    Effect.gen(function* () {
      let executable: string | null = null;
      let version: string | null = null;

      for (const path of binaryCandidates(binaryPath ?? id, directories)) {
        const installation = yield* attempt(async () => {
          const candidate = await realpath(path);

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

      let message: string | null = executable ? null : missingHarnessMessage(name, binaryPath);

      if (executable && id !== "claude")
        message = `${name} is installed, but this Chef build has no conversation adapter for it. Use Claude Code or run this CLI in a terminal.`;

      return {
        id,
        name,
        available: executable !== null && id === "claude",
        version,
        message,
        executable,
      };
    }),
  );
}
