import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const BASELINE_PATH = "tooling/lint/safety-comments-baseline.json";
const ALL_BRANCHES = "+refs/heads/*:refs/remotes/origin/*";

const MESSAGE =
  "The SAFETY baseline may only go down. Put the `// SAFETY:` comment on the unsafe code it " +
  `justifies, or delete the comment, instead of raising ${BASELINE_PATH}:`;

export const raisedEntries = (current, base, renames = {}) => {
  const raised = [];

  for (const [file, count] of Object.entries(current)) {
    const was = (Object.hasOwn(base, file) ? base[file] : base[renames[file]]) ?? 0;

    if (count > was) raised.push({ file, old: was, new: count });
  }

  return raised;
};

const git = (args, ok = false) => {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    if (ok) return null;

    throw new Error(`git ${args.join(" ")} failed`);
  }
};

const skip = (reason) => {
  console.warn(`safety-baseline-ratchet: ${reason}; skipping the check.`);
  process.exit(0);
};

const mergeBaseWith = (ref) =>
  git(["rev-parse", "--verify", "--quiet", ref], true)
    ? git(["merge-base", "HEAD", ref], true)
    : null;

const findMergeBase = () => {
  const base = process.env.GITHUB_BASE_REF || "dev";
  const ref = `origin/${base}`;
  const branch = `+refs/heads/${base}:refs/remotes/origin/${base}`;

  if (git(["rev-parse", "--verify", "--quiet", ref], true) === null)
    git(["fetch", "--no-tags", "origin", branch], true);

  let mergeBase = mergeBaseWith(ref);

  if (mergeBase === null) {
    const deepened = git(["fetch", "--no-tags", "--unshallow", "origin", ALL_BRANCHES], true);

    if (deepened === null) git(["fetch", "--no-tags", "origin", branch], true);

    mergeBase = mergeBaseWith(ref);
  }

  return mergeBase;
};

const renamesSince = (mergeBase) => {
  const diff = git(["diff", "-M", "--name-status", mergeBase], true) || "";
  const renames = {};

  for (const line of diff.split("\n")) {
    const [status, from, to] = line.split("\t");

    if (status?.startsWith("R") && from && to) renames[to] = from;
  }

  return renames;
};

const main = () => {
  const root = git(["rev-parse", "--show-toplevel"], true);

  if (root === null) skip("not a git repository or git is unavailable");

  const mergeBase = findMergeBase();

  if (mergeBase === null) skip("could not determine the merge-base with the base branch");

  const current = JSON.parse(readFileSync(path.join(root, BASELINE_PATH), "utf8"));
  const baseJson = git(["show", `${mergeBase}:${BASELINE_PATH}`], true);

  if (baseJson === null) skip("the base branch has no baseline yet");

  const base = JSON.parse(baseJson);

  const raised = raisedEntries(current, base, renamesSince(mergeBase));

  if (raised.length > 0) {
    const lines = raised.map((entry) => `  ${entry.file}: ${entry.old} -> ${entry.new}`);

    console.error(`${MESSAGE}\n${lines.join("\n")}`);
    process.exit(1);
  }
};

if (import.meta.main) main();
