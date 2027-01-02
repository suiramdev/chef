import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const source = fileURLToPath(new URL("../native/caps-light.swift", import.meta.url));

export async function buildCapsLight(resourcesDir) {
  if (process.platform !== "darwin") return [];

  const output = path.join(resourcesDir, "caps-light");
  const target = `${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos12.0`;

  try {
    await promisify(execFile)("xcrun", ["swiftc", "-O", "-target", target, source, "-o", output]);

    return [output];
  } catch (error) {
    if (process.env.CI) throw error;
    console.warn("swiftc failed; packaging Chef without the Caps Lock light:", error.message);

    return [];
  }
}
