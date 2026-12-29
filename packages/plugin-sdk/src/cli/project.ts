import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { PluginManifest } from "@chef/domain";
import { Option, Result, Schema } from "effect";

import { Failure } from "./failure";

export type Part = "app" | "daemon";

export interface PartFiles {
  readonly part: Part;
  readonly source: string | undefined;
  readonly output: string;
}

export interface Project {
  readonly folder: string;
  readonly version: string;
  readonly manifest: PluginManifest;
  readonly parts: ReadonlyArray<PartFiles>;
}

const Package = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.optional(Schema.String),
    type: Schema.optional(Schema.String),
    chef: Schema.optional(Schema.Unknown),
  }),
);

const decodePackage = Schema.decodeUnknownOption(Package);
const decodeManifest = Schema.decodeUnknownResult(PluginManifest);
const extensions = [".tsx", ".ts", ".jsx", ".js", ".mjs"];

export const partNames: Readonly<Record<Part, string>> = {
  app: "interface part",
  daemon: "daemon part",
};

function sourceOf(folder: string, entry: string): string | undefined {
  const name = path.basename(entry, path.extname(entry));

  return extensions
    .map((extension) => path.join(folder, "src", `${name}${extension}`))
    .find((file) => existsSync(file));
}

export async function readProject(directory: string): Promise<Project> {
  const folder = path.resolve(directory);
  const file = path.join(folder, "package.json");
  const text = await readFile(file, "utf8").catch((cause: unknown) => {
    throw new Failure(`${folder} has no package.json. Is it the plug-in's folder?`, { cause });
  });

  const found = Option.getOrThrowWith(
    decodePackage(text),
    () => new Failure(`${file} isn't valid JSON.`),
  );

  if (found.chef === undefined) throw new Failure(`${file} has no "chef" section.`);

  const manifest = Result.getOrThrowWith(
    decodeManifest(found.chef),
    (cause) => new Failure(`Chef can't read the "chef" section of ${file}. ${cause.message}`),
  );

  const parts = (["app", "daemon"] as const).flatMap((part): ReadonlyArray<PartFiles> => {
    const entry = manifest[part];

    return entry === undefined
      ? []
      : [{ part, source: sourceOf(folder, entry), output: path.resolve(folder, entry) }];
  });

  if (manifest.daemon?.endsWith(".js") && found.type !== "module")
    throw new Failure(`${file} needs "type": "module" for its daemon part.`);

  return { folder, version: found.version ?? "0.0.0", manifest, parts };
}
