import { execFileSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";

// SAFETY: signal a PID only while its start time matches, never a reused PID or a process this test did not start.
export function ownedTree(roots: readonly number[]): Map<number, string> {
  const table = execFileSync("ps", ["-axo", "pid=,ppid=,lstart="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => {
      const [pid, parent, ...start] = line.trim().split(/\s+/);

      return { pid: Number(pid), parent: Number(parent), start: start.join(" ") };
    });

  const tree = new Map<number, string>();

  for (const row of table) if (roots.includes(row.pid)) tree.set(row.pid, row.start);
  let grown = true;

  while (grown) {
    grown = false;

    for (const row of table)
      if (tree.has(row.parent) && !tree.has(row.pid)) {
        tree.set(row.pid, row.start);
        grown = true;
      }
  }

  return tree;
}

export function survivors(tree: ReadonlyMap<number, string>): number[] {
  return execFileSync("ps", ["-axo", "pid=,stat=,lstart="], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .filter(
      ([pid, state, ...start]) =>
        tree.get(Number(pid)) === start.join(" ") && !state?.startsWith("Z"),
    )
    .map(([pid]) => Number(pid));
}

export const trashedEntries = (dataDirectory: string) =>
  readdir(path.join(dataDirectory, "worktrees", ".trash")).then(
    (entries) => entries.length,
    () => 0,
  );
