import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const gateScript = `import { request } from "node:http";
import { text } from "node:stream/consumers";

const refuse = (reason) => {
  process.stderr.write(typeof reason === "string" ? reason : "Chef could not approve this tool call.");
  process.exit(2);
};

const input = await text(process.stdin);
const url = process.env.CHEF_GATEWAY;

if (!url) refuse();

const sent = request(url + "/hook", { method: "POST" }, (response) => {
  text(response).then(
    (body) => {
      if (response.statusCode === 200) process.stdout.write(body);
      else if (response.statusCode !== 204) refuse(response.statusCode === 403 ? body : undefined);
    },
    refuse,
  );
});

sent.on("error", refuse);
sent.end(input);
`;

const commandScript = `import { existsSync } from "node:fs";
import { request } from "node:http";
import { spawn } from "node:child_process";

const gitBash = (process.env.ProgramFiles || "C:/Program Files") + "/Git/bin/bash.exe";

const fail = (message) => {
  process.stderr.write(message + "\\n");
  process.exit(1);
};

const sent = request(process.env.CHEF_GATEWAY + "/command/" + process.argv[2], { method: "POST" }, (response) => {
  const chunks = [];

  response.on("data", (chunk) => chunks.push(chunk));
  response.on("end", () => {
    if (response.statusCode !== 200) fail("Chef could not prepare this command.");

    const { command, environment, filter } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const windows = process.platform === "win32";
    const child = spawn(windows ? (existsSync(gitBash) ? gitBash : "bash") : process.env.SHELL || "/bin/sh", ["-c", command], {
      env: { ...process.env, ...environment },
      stdio: ["inherit", "pipe", "pipe"],
    });

    let lost = false;

    const hide = (stream, target) => {
      const stop = () => {
        lost = true;
        stream.unpipe();
        stream.resume();
        child.kill();
      };

      const upload = request(process.env.CHEF_GATEWAY + "/redact/" + filter, { method: "POST" }, (hidden) => {
        if (hidden.statusCode === 200) hidden.pipe(target, { end: false });
        else {
          hidden.resume();
          stop();
        }
      });

      upload.on("error", stop);
      stream.pipe(upload);

      return new Promise((resolve) => upload.on("close", resolve));
    };

    const outputs = [hide(child.stdout, process.stdout), hide(child.stderr, process.stderr)];

    for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));

    child.on("error", () => fail("Chef could not start a shell."));
    child.on("close", (code, signal) => {
      Promise.all(outputs).then(() => {
        if (lost) fail("Chef could not hide the credentials in this command's output.");

        process.exitCode = signal ? 1 : (code ?? 1);
      });
    });
  });
});

sent.on("error", () => fail("Chef stopped before it could run this command."));
sent.end();
`;

export const waitForUserSeconds = 7 * 24 * 60 * 60;

export interface HookScripts {
  readonly gate: string;
  readonly command: string;
  readonly hooksDirectory: string;
}

export async function writeHookScripts(directory: string): Promise<HookScripts> {
  const scripts: HookScripts = {
    gate: join(directory, "gate.mjs"),
    command: join(directory, "command.mjs"),
    hooksDirectory: join(directory, "hooks"),
  };

  const hook = { type: "command", command: runs(scripts.gate), timeout: waitForUserSeconds };
  const everyTool = [{ matcher: "*", hooks: [hook] }];

  await mkdir(join(scripts.hooksDirectory, ".agents"), { recursive: true, mode: 0o700 });
  await Promise.all([
    writeFile(scripts.gate, gateScript, { mode: 0o600 }),
    writeFile(scripts.command, commandScript, { mode: 0o600 }),
    writeFile(
      join(scripts.hooksDirectory, ".agents", "hooks.json"),
      JSON.stringify({ chef: { PreToolUse: everyTool, PostToolUse: everyTool } }),
      { mode: 0o600 },
    ),
  ]);

  return scripts;
}

export const quoted = (value: string): string =>
  process.platform === "win32" ? `"${value}"` : `'${value.replaceAll("'", `'\\''`)}'`;

export const runs = (script: string, ...args: readonly string[]): string =>
  [process.execPath, script, ...args].map(quoted).join(" ");
