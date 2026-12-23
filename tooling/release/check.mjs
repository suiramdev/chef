import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const releasesDir = fileURLToPath(new URL("../../releases/", import.meta.url));
const versionPattern = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const pngSignature = "89504e470d0a1a0a";
const thumbnailSize = { width: 1600, height: 900 };
const thumbnailLimit = 1024 * 1024;

const commitTitle =
  /^\s*[-*]\s+(?:feat|fix|chore|ci|docs|refactor|test|build|perf)(?:\([^)]*\))?!?:/m;

const read = (file) =>
  readFile(file).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });

function thumbnailProblems(png) {
  if (!png) return ["thumbnail.png is missing"];
  if (png.length < 24 || png.toString("hex", 0, 8) !== pngSignature)
    return ["thumbnail.png is not a PNG"];

  const problems = [];
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);

  if (width !== thumbnailSize.width || height !== thumbnailSize.height)
    problems.push(
      `thumbnail.png is ${width} × ${height}, expected ${thumbnailSize.width} × ${thumbnailSize.height}`,
    );

  if (png.length > thumbnailLimit) problems.push("thumbnail.png is larger than 1 MB");

  return problems;
}

function notesProblems(contents) {
  if (!contents) return ["notes.md is missing"];
  const [first = "", ...rest] = contents.toString("utf8").split("\n");
  const body = rest.join("\n").trim();
  const problems = [];

  if (!/^!\[[^\]]*\S[^\]]*\]\(thumbnail\.png\)$/.test(first.trim()))
    problems.push("notes.md must start with ![alt text](thumbnail.png)");

  if (!/^(?![#\-*!]).*\S/m.test(body)) problems.push("notes.md must say what the release brings");
  if (!/^[-*]\s+\S/m.test(body)) problems.push("notes.md must list what people can now do");
  if (/\bTODO\b/.test(body)) problems.push("notes.md still has a TODO");
  if (commitTitle.test(body)) problems.push("notes.md lists commit titles, write it for users");

  return problems;
}

export async function checkReleases(directory, version) {
  if (version !== undefined && !versionPattern.test(version))
    return [`${version} is not a version such as 0.3.0`];

  const versions = (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  const thumbnails = new Map();
  const problems = [];

  for (const name of versions.includes(version) ? versions : [...versions, version]) {
    if (name === undefined) continue;
    const folder = path.join(directory, name);
    const thumbnail = await read(path.join(folder, "thumbnail.png"));
    const found = [
      ...(versionPattern.test(name) ? [] : ["the folder is not named after a version"]),
      ...thumbnailProblems(thumbnail),
      ...notesProblems(await read(path.join(folder, "notes.md"))),
    ];

    if (thumbnail) {
      const digest = createHash("sha256").update(thumbnail).digest("hex");
      const other = thumbnails.get(digest);

      if (other) found.push(`thumbnail.png is the same picture as releases/${other}`);
      thumbnails.set(digest, name);
    }

    problems.push(...found.map((problem) => `releases/${name}: ${problem}`));
  }

  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = process.argv[2];
  const problems = await checkReleases(releasesDir, version);

  for (const problem of problems)
    console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);

  if (problems.length > 0) {
    console.error("docs/releasing.md says how to make a release's thumbnail and notes.");
    process.exitCode = 1;
  } else console.log(version ? `Release ${version} is ready to publish` : "Releases OK");
}
