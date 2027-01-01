#!/usr/bin/env node
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const argv = process.argv.slice(2);

if (argv[0] === "--version") {
  console.log("10.9.0");
  process.exit(0);
}

if (argv[0] !== "--yes" || argv[1] !== "skills@1") {
  console.error(`unexpected npx call: ${argv.join(" ")}`);
  process.exit(2);
}

const [command, ...rest] = argv.slice(2);
const global = rest.includes("--global") || rest.includes("-g");
const agent = rest[rest.indexOf("--agent") + 1];

const positional = rest.filter(
  (arg, index) => !arg.startsWith("-") && rest[index - 1] !== "--agent",
);

if (process.env.SKILLS_FIXTURE_LOG)
  appendFileSync(
    process.env.SKILLS_FIXTURE_LOG,
    `${JSON.stringify({
      command,
      args: rest,
      cwd: process.cwd(),
      stdin: process.stdin.isTTY ?? false,
    })}\n`,
  );

if (rest.includes("--agent") && agent !== "codex") {
  console.error(`unsupported agent in this fixture: ${agent}`);
  process.exit(2);
}

const base = global ? homedir() : process.cwd();
const skillsDirectory = join(base, ".agents", "skills");

const lockFile = global
  ? join(homedir(), ".agents", ".skill-lock.json")
  : join(process.cwd(), "skills-lock.json");

const readLock = () =>
  existsSync(lockFile)
    ? JSON.parse(readFileSync(lockFile, "utf8"))
    : { version: global ? 3 : 1, skills: {} };

const writeLock = (lock) => {
  mkdirSync(join(lockFile, ".."), { recursive: true });
  writeFileSync(lockFile, JSON.stringify(lock, null, 2));
};

if (command === "add") {
  const [source] = positional;

  if (source.includes("missing")) {
    console.log("◇  Cloning repository…");
    console.error(`✗ Failed to clone ${source}: repository not found`);
    process.exit(1);
  }

  const [repository, only] = source.split("@");
  const name = only ?? basename(repository);
  const lock = readLock();

  mkdirSync(join(skillsDirectory, name), { recursive: true });
  writeFileSync(
    join(skillsDirectory, name, "SKILL.md"),
    `---\nname: ${name}\ndescription: Installed from ${repository}\n---\nVersion 1\n`,
  );

  lock.skills[name] = { source: repository, sourceType: "github" };
  writeLock(lock);
  process.exit(0);
}

if (command === "update") {
  for (const name of positional)
    appendFileSync(join(skillsDirectory, name, "SKILL.md"), "Version 2\n");

  console.log(`✓ Updated ${positional.length} skill(s)`);
  process.exit(0);
}

if (command === "remove") {
  const lock = readLock();

  for (const name of positional) {
    rmSync(join(skillsDirectory, name), { recursive: true, force: true });
    delete lock.skills[name];
  }

  writeLock(lock);
  process.exit(0);
}

console.error(`unknown skills command: ${command}`);

process.exit(2);
