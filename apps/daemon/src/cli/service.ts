import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

import { Option, Schema } from "effect";

import type { CliArguments } from "./options";

const execute = promisify(execFile);

export const systemdUnitName = "chef-daemon.service";
export const launchdLabel = "dev.chef.daemon";

export type ServicePaths = {
  readonly envFile: string;
  readonly definition: string;
  readonly logDir: string | null;
};

export function servicePaths(home: string, platform: NodeJS.Platform): ServicePaths {
  const envFile = join(home, ".config", "chef", "daemon.env");

  return platform === "darwin"
    ? {
        envFile,
        definition: join(home, "Library", "LaunchAgents", `${launchdLabel}.plist`),
        logDir: join(home, "Library", "Logs", "Chef"),
      }
    : {
        envFile,
        definition: join(home, ".config", "systemd", "user", systemdUnitName),
        logDir: null,
      };
}

export function daemonExecutable(environment: NodeJS.ProcessEnv): ReadonlyArray<string> {
  const wrapper = environment.CHEF_DAEMON_EXECUTABLE;

  if (wrapper) return [wrapper];

  const entry = process.argv[1];

  return entry ? [process.execPath, resolve(entry)] : [process.execPath];
}

export function serviceCommand(
  executable: ReadonlyArray<string>,
  envFile: string,
  options: Pick<CliArguments, "dataDir" | "projectsDir" | "listen">,
): ReadonlyArray<string> {
  return [
    ...executable,
    "serve",
    "--env-file",
    envFile,
    ...(options.dataDir ? ["--data-dir", resolve(options.dataDir)] : []),
    ...(options.projectsDir ? ["--projects-dir", resolve(options.projectsDir)] : []),
    ...(options.listen ? ["--listen", options.listen] : []),
  ];
}

const systemdQuote = (value: string): string =>
  `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("%", "%%")
    .replaceAll("$", "$$$$")}"`;

export function systemdUnit(command: ReadonlyArray<string>): string {
  return `[Unit]
Description=Chef daemon
Documentation=https://github.com/suiramdev/chef/blob/dev/apps/daemon/README.md

[Service]
Type=simple
ExecStart=${command.map(systemdQuote).join(" ")}
Environment=CHEF_DAEMON_MANAGED=1
Restart=on-failure
RestartSec=2
KillMode=control-group
TimeoutStopSec=30

[Install]
WantedBy=default.target
`;
}

const xml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

export function launchdPlist(command: ReadonlyArray<string>, logDir: string): string {
  const log = xml(join(logDir, "daemon.log"));

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${launchdLabel}</string>
  <key>ProgramArguments</key>
  <array>
${command.map((argument) => `    <string>${xml(argument)}</string>`).join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>CHEF_DAEMON_MANAGED</key>
    <string>1</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${log}</string>
  <key>StandardErrorPath</key>
  <string>${log}</string>
</dict>
</plist>
`;
}

export function initialEnvFile(environment: NodeJS.ProcessEnv): string {
  return `# Environment of the Chef daemon service: KEY=value lines that override the service manager's
# environment. Edit, then restart the service. Command-line flags in the service definition win.
# PATH as seen by \`chef-daemon install-service\`, so the daemon finds git, gh and agent CLIs.
PATH=${environment.PATH ?? "/usr/local/bin:/usr/bin:/bin"}
# CHEF_DAEMON_TCP=127.0.0.1:7420
# CHEF_DAEMON_TOKEN=
# CHEF_DAEMON_ALLOWED_ORIGINS=https://chef.example.com
`;
}

export class ServiceError extends Error {
  override readonly name = "ServiceError";
}

const decodeStderr = Schema.decodeUnknownOption(Schema.Struct({ stderr: Schema.String }));

const run = (command: string, args: ReadonlyArray<string>) =>
  execute(command, [...args], { timeout: 30_000 }).catch((cause: unknown) => {
    const stderr = Option.match(decodeStderr(cause), {
      onNone: () => "",
      onSome: (output) => output.stderr.trim(),
    });

    throw new ServiceError(`${command} ${args.join(" ")} failed${stderr ? `: ${stderr}` : ""}`, {
      cause,
    });
  });

const attempted = (command: string, args: ReadonlyArray<string>) =>
  run(command, args).then(
    () => true,
    () => false,
  );

function homeOf(environment: NodeJS.ProcessEnv): string {
  const home = environment.HOME;

  if (!home) throw new ServiceError("HOME isn't set, so there is no user service directory.");

  return home;
}

function supported(platform: NodeJS.Platform): void {
  if (platform !== "linux" && platform !== "darwin")
    throw new ServiceError(
      `install-service supports Linux (systemd) and macOS (launchd), not ${platform}.`,
    );
}

const launchdDomain = () => `gui/${process.getuid?.() ?? 0}`;

export async function installService(
  options: Pick<CliArguments, "dataDir" | "projectsDir" | "listen">,
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): Promise<number> {
  supported(platform);
  const paths = servicePaths(homeOf(environment), platform);
  const command = serviceCommand(daemonExecutable(environment), paths.envFile, options);

  await mkdir(dirname(paths.envFile), { recursive: true, mode: 0o700 });

  if (!existsSync(paths.envFile))
    await writeFile(paths.envFile, initialEnvFile(environment), { mode: 0o600 });

  await mkdir(dirname(paths.definition), { recursive: true });

  if (platform === "darwin") {
    const logDir = paths.logDir ?? dirname(paths.definition);
    await mkdir(logDir, { recursive: true });
    await writeFile(paths.definition, launchdPlist(command, logDir));
    await attempted("launchctl", ["bootout", `${launchdDomain()}/${launchdLabel}`]);
    await run("launchctl", ["bootstrap", launchdDomain(), paths.definition]);
    console.log(`Installed the launchd agent ${paths.definition}`);
    console.log(`Logs: ${join(logDir, "daemon.log")}`);
  } else {
    await writeFile(paths.definition, systemdUnit(command));
    await run("systemctl", ["--user", "daemon-reload"]);
    await run("systemctl", ["--user", "enable", systemdUnitName]);
    await run("systemctl", ["--user", "restart", systemdUnitName]);
    console.log(`Installed the systemd user unit ${paths.definition}`);
    console.log(`Logs: journalctl --user -u ${systemdUnitName} -f`);

    const user = environment.USER ?? environment.LOGNAME;

    const lingering =
      (await attempted("loginctl", ["enable-linger", ...(user ? [user] : [])])) ||
      (await run("loginctl", [
        "show-user",
        user ?? String(process.getuid?.()),
        "-p",
        "Linger",
        "--value",
      ]).then(
        ({ stdout }) => stdout.trim() === "yes",
        () => false,
      ));

    if (!lingering)
      console.warn(
        `Couldn't enable linger, so the daemon stops when you log out. Run: sudo loginctl enable-linger ${user ?? "$USER"}`,
      );
  }

  console.log(`Environment file: ${paths.envFile}`);
  console.log(`Command: ${command.join(" ")}`);

  return 0;
}

export async function uninstallService(
  environment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): Promise<number> {
  supported(platform);
  const paths = servicePaths(homeOf(environment), platform);

  if (platform === "darwin")
    await attempted("launchctl", ["bootout", `${launchdDomain()}/${launchdLabel}`]);
  else await attempted("systemctl", ["--user", "disable", "--now", systemdUnitName]);

  const existed = existsSync(paths.definition);
  await rm(paths.definition, { force: true });

  if (platform !== "darwin") await attempted("systemctl", ["--user", "daemon-reload"]);

  console.log(
    existed ? `Removed ${paths.definition}` : `No service was installed at ${paths.definition}`,
  );

  console.log(`Kept ${paths.envFile} and the data directory.`);

  return 0;
}
