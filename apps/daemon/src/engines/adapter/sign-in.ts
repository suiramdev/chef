import { spawn } from "node:child_process";
import { stripVTControlCharacters } from "node:util";

import type { AgentProfile, CliAgent, Environment } from "./agents";
import { profiledEnvironment } from "./agents";

const linkPattern = /https:\/\/[^\s"'<>]+/g;
const deviceCodePattern = /^\s*([A-Z0-9]{4,5}-[A-Z0-9]{4,6})\s*$/m;
const keptOutput = 20_000;

export interface SignInPrompts {
  readonly signal: AbortSignal;
  readonly link: (url: string) => void;
  readonly deviceCode: (code: string, url: string) => void;
  readonly code: (signal: AbortSignal) => Promise<string>;
}

export async function runSignIn(
  agent: CliAgent,
  {
    binary,
    args,
    profile,
    environment,
  }: {
    readonly binary: string;
    readonly args: readonly string[];
    readonly profile: AgentProfile;
    readonly environment: Environment;
  },
  prompts: SignInPrompts,
): Promise<void> {
  const ended = new AbortController();
  const child = spawn(binary, [...args], {
    env: { ...profiledEnvironment(agent, environment, profile), BROWSER: "true", NO_COLOR: "1" },
    signal: prompts.signal,
    stdio: ["pipe", "pipe", "pipe"],
    shell: process.platform === "win32" && binary.endsWith(".cmd"),
  });

  let output = "";
  let linked = false;
  let asked = false;

  child.stdin.on("error", () => undefined);

  const read = (data: Buffer) => {
    output = (output + stripVTControlCharacters(data.toString("utf8"))).slice(-keptOutput);

    const complete = output.slice(0, output.lastIndexOf("\n") + 1);
    const url = (complete.match(linkPattern) ?? []).find((link) =>
      /oauth|device|authorize|login/.test(link),
    );

    const device = deviceCodePattern.exec(complete)?.[1];

    if (url && !linked) {
      if (args.includes("--device-auth")) {
        if (device === undefined) return;
        prompts.deviceCode(device, url);
      } else prompts.link(url);

      linked = true;
    }

    if (!asked && /paste code here/i.test(output)) {
      asked = true;
      prompts.code(AbortSignal.any([ended.signal, prompts.signal])).then(
        (code) => child.stdin.write(`${code}\n`),
        () => undefined,
      );
    }
  };

  child.stdout.on("data", read);
  child.stderr.on("data", read);

  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });

    if (code !== 0) {
      const last = output.trim().split("\n").at(-1)?.trim();

      throw new Error(last && last.length < 200 ? last : `${agent.name} ended the sign-in.`);
    }
  } finally {
    ended.abort(new Error("The sign-in ended."));
  }
}
