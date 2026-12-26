import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Option, Schema } from "effect";

import { Failure } from "./failure";

const Addresses = Schema.Record(Schema.String, Schema.String);

const OverridePoints = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  chef: Schema.String,
  sdk: Schema.String,
  operations: Schema.Array(Schema.String),
  modules: Schema.Array(Schema.String),
  app: Addresses,
  daemon: Addresses,
  files: Schema.Record(Schema.String, Schema.String),
});

export type OverridePoints = typeof OverridePoints.Type;

const decodePoints = Schema.decodeUnknownOption(Schema.fromJsonString(OverridePoints));

export const pointsFile = "override-points.json";

const releases = "https://github.com/suiramdev/chef/releases";

const own = fileURLToPath(new URL(`../${pointsFile}`, import.meta.url));

function readable(text: string, from: string): OverridePoints {
  return Option.getOrThrowWith(
    decodePoints(text),
    () => new Failure(`${from} isn't a list of override points this command can read.`),
  );
}

async function download(version: string): Promise<OverridePoints> {
  const url =
    version === "latest"
      ? `${releases}/latest/download/${pointsFile}`
      : `${releases}/download/v${version}/${pointsFile}`;

  const name = version === "latest" ? "The latest Chef release" : `Chef ${version}`;

  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) }).catch(
    (cause: unknown) => {
      throw new Failure(`Couldn't reach ${url}. Check your internet connection.`, { cause });
    },
  );

  if (response.status === 404)
    throw new Failure(
      `${name} has no list of override points: it doesn't exist, or came out before plug-ins.`,
    );

  if (!response.ok) throw new Failure(`${url} answered ${response.status}. Try again later.`);

  return readable(await response.text(), url);
}

export async function readPoints(chef: string | undefined): Promise<OverridePoints> {
  if (chef === undefined) {
    const text = await readFile(own, "utf8").catch(() => undefined);

    return text === undefined ? download("latest") : readable(text, own);
  }

  if (chef === "latest" || /^v?\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(chef))
    return download(chef.replace(/^v/, ""));

  const file = path.resolve(chef);
  const text = await readFile(file, "utf8").catch((cause: unknown) => {
    throw new Failure(`${chef} is neither a Chef version, such as 0.4.0, nor a file.`, { cause });
  });

  return readable(text, file);
}
