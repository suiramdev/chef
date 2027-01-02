import { execFile, spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import type { SystemSleep } from "./keep-awake";

const execute = promisify(execFile);

const powershell = (script: string) =>
  ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script] as const;

const windowsHold = `
$ErrorActionPreference = 'Stop'
$power = Add-Type -PassThru -Name Power -Namespace Chef -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint state);'
if ($power::SetThreadExecutionState([uint32]2147483649) -eq 0) { exit 1 }
[void][Console]::In.ReadToEnd()
`;

const windowsPowerLine =
  "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus";

const holds: Partial<Record<NodeJS.Platform, readonly [string, ...string[]]>> = {
  darwin: ["/usr/bin/caffeinate", "-i", "/bin/cat"],
  linux: [
    "systemd-inhibit",
    "--what=idle",
    "--who=Chef",
    "--why=Agents are working",
    "--mode=block",
    "cat",
  ],
  win32: powershell(windowsHold),
};

async function run([command, ...args]: readonly [string, ...string[]]): Promise<string> {
  const { stdout } = await execute(command, args, { timeout: 10_000, windowsHide: true });

  return stdout;
}

export async function linuxPluggedIn(directory = "/sys/class/power_supply"): Promise<boolean> {
  const read = (supply: string, name: string) =>
    readFile(join(directory, supply, name), "utf8").then(
      (value) => value.trim(),
      () => "",
    );

  const supplies = await Promise.all(
    (await readdir(directory).catch(() => [])).map(async (supply) => ({
      type: await read(supply, "type"),
      scope: await read(supply, "scope"),
      online: await read(supply, "online"),
    })),
  );

  const own = supplies.filter((supply) => supply.scope !== "Device");

  return (
    !own.some((supply) => supply.type === "Battery") ||
    own.some((supply) => supply.type !== "Battery" && supply.online === "1")
  );
}

export function systemSleep(platform: NodeJS.Platform = process.platform): SystemSleep {
  const hold = holds[platform];

  return {
    async unavailable() {
      if (!hold) return "Chef can't keep this system awake.";
      if (platform !== "linux") return undefined;

      return run(["systemd-inhibit", "--what=idle", "true"]).then(
        () => undefined,
        () =>
          "Chef can't keep this computer awake: it needs systemd, which isn't available here, such as in a container.",
      );
    },
    async pluggedIn() {
      if (platform === "linux") return linuxPluggedIn();
      if (platform === "darwin")
        return !(await run(["/usr/bin/pmset", "-g", "batt"])).includes("'Battery Power'");

      return (await run(powershell(windowsPowerLine))).trim() !== "Offline";
    },
    prevent(ended) {
      if (!hold) throw new Error("This system can't be kept awake.");

      const [command, ...args] = hold;
      const helper = spawn(command, args, {
        stdio: ["pipe", "ignore", "ignore"],
        windowsHide: true,
      });

      helper.stdin.on("error", () => undefined);
      helper.on("error", ended);
      helper.on("exit", (code) => ended(new Error(`The keep-awake helper exited with ${code}.`)));

      return () => {
        helper.stdin.end();
      };
    },
  };
}
