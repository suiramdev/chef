import { mkdir } from "node:fs/promises";
import { basename } from "node:path";

import { Option, Schema } from "effect";

import { execute } from "../forge/cli-tools";
import { hasErrorCode } from "../shared/errors";
import { type SkillLocation, SkillError, builtinSkillError, installedSkills } from "./catalog";

const terminalEscape = new RegExp(String.raw`\u001b\[[0-9;?]*[A-Za-z]`, "g");

const cliNoise = /^(?:Tip:|Canceled$|Cancelled$|Done!?$|Installation failed$)/;

const CliFailure = Schema.Struct({ stdout: Schema.String, stderr: Schema.String });
const cliFailure = Schema.decodeUnknownOption(CliFailure);
const timedOut = Schema.is(Schema.Struct({ killed: Schema.Literal(true) }));

function cliReason(cause: unknown): string {
  return Option.match(cliFailure(cause), {
    onNone: () => "",
    onSome: ({ stdout, stderr }) =>
      `${stdout}\n${stderr}`
        .replace(terminalEscape, "")
        .split("\n")
        .map((line) => (line.split("\r").at(-1) ?? "").replace(/^[\s│┌└◇◆●■▲✗✓-]+/u, ""))
        .filter((line) => /[A-Za-z]/.test(line) && !cliNoise.test(line))
        .slice(-6)
        .join("\n")
        .slice(-1200),
  });
}

let cliQueue: Promise<unknown> = Promise.resolve();

async function runSkillsCli(
  location: SkillLocation,
  args: readonly string[],
  action: string,
  signal: AbortSignal,
): Promise<void> {
  await mkdir(location.cliDirectory, { recursive: true, mode: 0o700 });

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: "1",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    DISABLE_TELEMETRY: "1",
    DO_NOT_TRACK: "1",
    GIT_TERMINAL_PROMPT: "0",
    npm_config_yes: "true",
    npm_config_update_notifier: "false",
  };

  const run = cliQueue.then(() =>
    execute("npx", ["--yes", "skills@1", ...args], {
      cwd: location.cliDirectory,
      timeout: 170_000,
      maxBuffer: 4 * 1024 * 1024,
      encoding: "utf8",
      signal,
      env,
    }),
  );

  cliQueue = run.catch(() => undefined);

  await run.catch((cause: unknown) => {
    if (hasErrorCode(cause, "ENOENT"))
      throw new SkillError("npx isn't available. Install Node.js to manage skills.sh skills.");

    if (signal.aborted) throw new SkillError("The local service is shutting down.");
    if (timedOut(cause)) throw new SkillError(`Couldn't ${action}: skills.sh took too long.`);

    const reason = cliReason(cause);

    throw new SkillError(`Couldn't ${action}.${reason ? `\n${reason}` : ""}`);
  });
}

export function installSkills(
  location: SkillLocation,
  source: string,
  signal: AbortSignal,
): Promise<void> {
  return runSkillsCli(
    location,
    ["add", source, "--agent", "pi", "--yes"],
    `install skills from ${source}`,
    signal,
  ).catch((cause: unknown) => {
    throw cause instanceof SkillError ? new SkillError(cause.message, "source") : cause;
  });
}

async function skillsShNames(location: SkillLocation, names: readonly string[]) {
  const skills = await installedSkills(location);

  return names.map((name) => {
    const skill = skills.find((item) => item.name === name);

    if (!skill) throw new SkillError(`The skill “${name}” no longer exists.`);
    if (skill.source.type === "chef") throw builtinSkillError(name);
    if (skill.source.type !== "skills.sh")
      throw new SkillError(`“${name}” is a local skill and has no skills.sh source.`);

    return basename(skill.directory);
  });
}

export async function updateSkills(
  location: SkillLocation,
  names: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  const folders = await skillsShNames(location, names);

  await runSkillsCli(
    location,
    ["update", ...folders, "--project", "--yes"],
    names.length === 1 ? `update ${names[0]}` : "update skills",
    signal,
  );
}

export async function removeSkill(
  location: SkillLocation,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  const [folder] = await skillsShNames(location, [name]);

  await runSkillsCli(
    location,
    ["remove", folder!, "--agent", "pi", "--yes"],
    `remove ${name}`,
    signal,
  );
}
