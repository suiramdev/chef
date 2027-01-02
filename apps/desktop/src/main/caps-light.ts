import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { app } from "electron";

export type CapsLightMode = "blink" | "test" | "off";

function helperPath(): string | null {
  if (process.env.CHEF_CAPS_LIGHT_EXECUTABLE) return process.env.CHEF_CAPS_LIGHT_EXECUTABLE;
  const bundled = path.join(process.resourcesPath, "caps-light");

  return process.platform === "darwin" && app.isPackaged && existsSync(bundled) ? bundled : null;
}

let blinking: ChildProcess | undefined;

export async function capsLightSupported(): Promise<boolean> {
  const helper = helperPath();

  if (!helper) return false;
  if (blinking) return true;

  try {
    await promisify(execFile)(helper, ["check"], { timeout: 5_000 });

    return true;
  } catch {
    return false;
  }
}

export function setCapsLight(mode: CapsLightMode): void {
  if (mode === "test" && blinking) return;

  blinking?.stdin?.end();
  blinking = undefined;

  const helper = helperPath();

  if (mode === "off" || !helper) return;

  const child = spawn(helper, [mode], { stdio: ["pipe", "ignore", "ignore"] });

  const ended = () => {
    if (blinking === child) blinking = undefined;
  };

  child.once("exit", ended);
  child.once("error", (error) => {
    ended();
    console.warn("Could not blink the Caps Lock light:", error.message);
  });

  child.stdin.on("error", () => undefined);
  blinking = child;
}
