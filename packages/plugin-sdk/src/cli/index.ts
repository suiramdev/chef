import path from "node:path";
import { parseArgs } from "node:util";

import { sdkVersion } from "../version";
import { build, watch } from "./build";
import { check } from "./check";
import { create } from "./create";
import { Failure } from "./failure";
import { find } from "./find";
import { readPoints } from "./points";
import { type Part, partNames, readProject } from "./project";

const help = `chef-plugin ${sdkVersion}: build plug-ins for Chef

  chef-plugin new <folder>      Create a plug-in
      --name <name>             What Chef shows. The folder's name otherwise
      --part <app|daemon>       Which part to add: the interface (app), the daemon, or
                                both by repeating it. The interface otherwise
  chef-plugin build [folder]    Build src into dist
  chef-plugin dev [folder]      Build again on each change. Chef loads each build of a
                                plug-in you added from a folder and turned on
  chef-plugin check [folder]    Say what doesn't work in a version of Chef
      --chef <version|file>     The version, latest, or a list of override points.
                                The Chef this command came with otherwise, or the latest
  chef-plugin find <words>      Find the address of a part of Chef. Takes --chef too

This command never turns a plug-in on. Do that in Chef, in Marketplace › Plug-ins.`;

const shownResults = 60;

const isPart = (value: string): value is Part => value === "app" || value === "daemon";

function partsOf(names: ReadonlyArray<string>): ReadonlySet<Part> {
  const unknown = names.find((name) => !isPart(name));

  if (unknown !== undefined) throw new Failure(`--part is app or daemon, not ${unknown}.`);

  return new Set(names.filter(isPart));
}

async function runCheck(folder: string, chef: string | undefined): Promise<void> {
  const project = await readProject(folder);
  const points = await readPoints(chef);
  const { overrides, problems, unreadable, unbuilt } = await check(project, points);
  const broken = overrides.filter(({ problem }) => problem !== null);
  const { name = project.manifest.id } = project.manifest;

  console.log(`${name} ${project.version} with Chef ${points.chef}`);

  for (const { target, problem } of overrides)
    console.log(
      problem === null ? `  works   ${target}` : `  broken  ${target}\n          ${problem}`,
    );

  for (const problem of problems) console.log(`  broken  ${problem}`);

  for (const target of unreadable)
    console.log(`  unknown ${target}\n          Write the whole address as one text to check it.`);

  for (const file of unbuilt)
    console.log(
      `  note    ${file} isn't built from this code yet. Run chef-plugin build before you share it.`,
    );

  if (broken.length + problems.length === 0) {
    console.log(
      overrides.length === 0 ? "It works, and overrides nothing." : "All its overrides work.",
    );

    return;
  }

  process.exitCode = 1;

  if (broken.length > 0)
    console.log(`${broken.length} of its ${overrides.length} overrides don't work.`);
}

async function runFind(words: ReadonlyArray<string>, chef: string | undefined): Promise<void> {
  if (words.length === 0) throw new Failure("Say what to look for: chef-plugin find reconnect");

  const points = await readPoints(chef);
  const found = find(points, words);

  for (const { target, file } of found.slice(0, shownResults))
    console.log(file === undefined ? `${target}  (operation)` : `${target}\n    ${file}`);

  if (found.length === 0) {
    process.exitCode = 1;
    console.log(`Chef ${points.chef} has nothing whose address contains all of these words.`);
  } else if (found.length > shownResults)
    console.log(`${found.length - shownResults} more. Add a word to narrow it down.`);
}

async function runDev(folder: string): Promise<void> {
  const project = await readProject(folder);
  const stop = await watch(project, (part, problem) =>
    problem === null
      ? console.log(`Built its ${partNames[part]}.`)
      : console.error(
          `Couldn't build its ${partNames[part]}. Chef keeps the last build.\n${problem}`,
        ),
  );

  console.log(
    `Watching ${project.folder}. To see it, add this folder once in Chef: Marketplace › Plug-ins › Add plug-in.`,
  );

  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => void stop().finally(() => process.exit()));
}

async function run(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      chef: { type: "string" },
      name: { type: "string" },
      part: { type: "string", multiple: true, default: ["app"] },
      help: { type: "boolean", short: "h", default: false },
      version: { type: "boolean", short: "v", default: false },
    },
  });

  const [command, ...rest] = positionals;
  const [folder = "."] = rest;

  if (values.version) console.log(sdkVersion);
  else if (values.help || command === undefined) console.log(help);
  else if (command === "new") {
    if (rest.length === 0) throw new Failure("Say where: chef-plugin new my-plugin");
    const created = await create(folder, partsOf(values.part), values.name);

    console.log(
      `Created ${created}\n\nNext:\n  cd ${path.relative(process.cwd(), created) || "."}\n  npm install\n  npm run dev`,
    );
  } else if (command === "build") {
    await build(await readProject(folder));
    console.log("Built.");
  } else if (command === "dev") await runDev(folder);
  else if (command === "check") await runCheck(folder, values.chef);
  else if (command === "find") await runFind(rest, values.chef);
  else throw new Failure(`There is no command named ${command}. See chef-plugin --help.`);
}

const isArgumentError = (cause: unknown): cause is Error =>
  cause instanceof Error && "code" in cause && String(cause.code).startsWith("ERR_PARSE_ARGS");

run().catch((cause: unknown) => {
  process.exitCode = 1;
  console.error(cause instanceof Failure || isArgumentError(cause) ? cause.message : cause);
});
