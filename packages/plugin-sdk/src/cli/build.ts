import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

import { Option } from "effect";
import type * as Esbuild from "esbuild";

import { Failure } from "./failure";
import { type Part, type PartFiles, partNames, type Project } from "./project";

export interface BuiltPart {
  readonly part: Part;
  readonly output: string;
  readonly built: boolean;
  readonly code: string;
  readonly imports: ReadonlyArray<string>;
}

const provided: Readonly<Record<Part, ReadonlyArray<string>>> = {
  app: [
    "react",
    "react-dom",
    "react/jsx-runtime",
    "react/jsx-dev-runtime",
    "@usechef/plugin-sdk/app",
    "@usechef/ui/*",
  ],
  daemon: ["@usechef/plugin-sdk/daemon"],
};

function loadEsbuild(folder: string): typeof Esbuild {
  const found = [path.join(folder, "package.json"), import.meta.url].flatMap((from) => {
    const load = createRequire(from);

    return Option.toArray(Option.liftThrowable((): typeof Esbuild => load("esbuild"))());
  });

  if (found[0]) return found[0];

  throw new Failure(`esbuild isn't installed. Run npm install in ${folder}, then try again.`);
}

const options = (
  { folder }: Project,
  { part, source, output }: PartFiles,
  write: boolean,
): Esbuild.BuildOptions => ({
  absWorkingDir: folder,
  entryPoints: [source ?? output],
  outfile: output,
  allowOverwrite: true,
  bundle: true,
  write,
  metafile: true,
  format: "esm",
  jsx: "automatic",
  target: part === "app" ? "es2022" : "node22",
  platform: part === "app" ? "browser" : "node",
  external: [...provided[part]],
  packages: source === undefined ? "external" : "bundle",
  loader: { ".css": "text", ".svg": "dataurl", ".png": "dataurl", ".woff2": "dataurl" },
  logLevel: "silent",
});

const messages = (failures: ReadonlyArray<Esbuild.Message>) =>
  failures
    .map(({ text, location }) =>
      location ? `${location.file}:${location.line}:${location.column + 1}: ${text}` : text,
    )
    .join("\n");

const isBuildFailure = (cause: unknown): cause is Esbuild.BuildFailure =>
  cause instanceof Error && "errors" in cause && Array.isArray(cause.errors);

const failed = (part: Part, cause: unknown) =>
  new Failure(
    `Couldn't build its ${partNames[part]}.\n${isBuildFailure(cause) ? messages(cause.errors) : String(cause)}`,
    { cause },
  );

function buildable(project: Project): ReadonlyArray<PartFiles> {
  const parts = project.parts.filter(({ source }) => source !== undefined);

  if (parts.length === 0)
    throw new Failure(
      `Nothing to build in ${path.join(project.folder, "src")}. A part named dist/app.js is built from src/app.tsx, .ts, .jsx or .js.`,
    );

  return parts;
}

export async function build(project: Project): Promise<void> {
  const parts = buildable(project);
  const esbuild = loadEsbuild(project.folder);

  for (const files of parts)
    await esbuild.build(options(project, files, true)).catch((cause: unknown) => {
      throw failed(files.part, cause);
    });
}

const isWritten = (file: string, code: string) =>
  readFile(file, "utf8").then(
    (written) => written === code,
    () => false,
  );

export function compile(project: Project): Promise<ReadonlyArray<BuiltPart>> {
  const esbuild = loadEsbuild(project.folder);

  return Promise.all(
    project.parts.map(async (files): Promise<BuiltPart> => {
      if (files.source === undefined && !existsSync(files.output))
        throw new Failure(
          `Its ${partNames[files.part]}, ${path.relative(project.folder, files.output)}, doesn't exist, and nothing in src builds it.`,
        );

      const result = await esbuild
        .build({ ...options(project, files, false), metafile: true, write: false })
        .catch((cause: unknown) => {
          throw failed(files.part, cause);
        });

      const code = result.outputFiles.map(({ text }) => text).join("\n");

      return {
        part: files.part,
        output: files.output,
        built: files.source === undefined || (await isWritten(files.output, code)),
        code,
        imports: Object.values(result.metafile.outputs)
          .flatMap(({ imports }) => imports)
          .filter(({ external }) => external)
          .map((item) => item.path),
      };
    }),
  );
}

export async function watch(
  project: Project,
  report: (part: Part, problem: string | null) => void,
): Promise<() => Promise<void>> {
  const parts = buildable(project);
  const esbuild = loadEsbuild(project.folder);

  const contexts = await Promise.all(
    parts.map((files) =>
      esbuild.context({
        ...options(project, files, true),
        plugins: [
          {
            name: "chef:report",
            setup(running) {
              running.onEnd(({ errors }) =>
                report(files.part, errors.length > 0 ? messages(errors) : null),
              );
            },
          },
        ],
      }),
    ),
  );

  await Promise.all(contexts.map((context) => context.watch()));

  return async () => {
    await Promise.all(contexts.map((context) => context.dispose()));
  };
}
