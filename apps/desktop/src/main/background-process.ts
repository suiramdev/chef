import { type ChildProcess, spawn } from "node:child_process";

type Options = { readonly cwd?: string; readonly env: NodeJS.ProcessEnv };

export function spawnInBackground(
  executable: string,
  args: readonly string[],
  { cwd, env }: Options,
): ChildProcess {
  if (process.platform !== "win32")
    return spawn(executable, args, { cwd, env, detached: true, stdio: "ignore" });

  const values = [executable, ...args];
  const names = values.map((_, index) => `CHEF_BACKGROUND_${index}`);

  return spawn(
    process.env.COMSPEC ?? "cmd.exe",
    ["/d", "/s", "/c", `"start "" /b ${names.map((name) => `"%${name}%"`).join(" ")}"`],
    {
      cwd,
      env: { ...env, ...Object.fromEntries(names.map((name, index) => [name, values[index]])) },
      stdio: "ignore",
      windowsHide: true,
      windowsVerbatimArguments: true,
    },
  );
}
