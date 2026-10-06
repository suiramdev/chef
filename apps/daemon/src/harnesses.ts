import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";

import type { HarnessStatus } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { attempt, runPromise } from "./errors";

const execute = promisify(execFile);

const harnesses = [
  { id: "claude", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "opencode", name: "OpenCode" },
  { id: "amp", name: "Amp" },
] as const;

const Authentication = Schema.Struct({ loggedIn: Schema.Boolean });
const AuthFailureOutput = Schema.Struct({ stdout: Schema.String });

export type DiscoveredHarness = Omit<HarnessStatus, "authentication"> & {
  executable: string | null;
};

/** The same executable search path is used for discovery and the separate status probe. */
function installationDirectories(): string[] {
  const home = homedir();

  return [
    ...new Set([
      ...(process.env.PATH ?? "")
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

/** Discovers actual installations without reading any account's authentication state. */
export function discoverHarnesses(): Promise<DiscoveredHarness[]> {
  const directories = installationDirectories();
  const environment = {
    ...process.env,
    PATH: directories.join(delimiter),
    NO_COLOR: "1",
  };

  return runPromise(
    Effect.forEach(
      harnesses,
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
      { concurrency: "unbounded" },
    ),
  );
}

/** Authentication belongs to an explicit status request, never executable discovery. */
export function harnessStatus(harness: DiscoveredHarness): Promise<HarnessStatus> {
  return runPromise(
    Effect.gen(function* () {
      const { executable, ...status } = harness;
      let authentication: HarnessStatus["authentication"] = "unknown";
      let message = status.message;

      if (harness.id === "claude" && executable) {
        const output = yield* attempt(() =>
          execute(executable, ["auth", "status"], {
            env: {
              ...process.env,
              PATH: installationDirectories().join(delimiter),
              NO_COLOR: "1",
            },
            timeout: 10000,
            maxBuffer: 64 * 1024,
          }),
        ).pipe(
          Effect.map((result) => result.stdout),
          Effect.catchAll((cause) => {
            const failure = Schema.decodeUnknownOption(AuthFailureOutput)(cause);

            return Effect.succeed(Option.isSome(failure) ? failure.value.stdout : "");
          }),
        );

        const result = Schema.decodeUnknownOption(Schema.parseJson(Authentication))(output);

        if (Option.isSome(result)) {
          authentication = result.value.loggedIn ? "ready" : "required";

          if (!result.value.loggedIn)
            message =
              "Claude Code is installed but not signed in. Run claude auth login in a terminal, then refresh harnesses.";
        }
      }

      return { ...status, authentication, message };
    }),
  );
}
