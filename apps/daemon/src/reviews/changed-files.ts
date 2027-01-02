import type { ForgeItemFile } from "@chef/domain";
import { patchLines } from "@chef/domain/patch-lines";

type NamedFile = Pick<ForgeItemFile, "path" | "originalPath" | "status">;

const statuses: Partial<Record<string, NamedFile["status"]>> = { A: "added", D: "deleted" };

function namedFiles(entries: ReadonlyArray<string>): ReadonlyArray<NamedFile & { parts: number }> {
  const files: Array<NamedFile & { parts: number }> = [];
  const values = entries.values();

  for (const code of values) {
    const letter = code.charAt(0);
    const first = values.next().value ?? "";
    const renamed = letter === "R" || letter === "C";

    files.push({
      path: renamed ? (values.next().value ?? "") : first,
      originalPath: renamed ? first : null,
      status: renamed ? "renamed" : (statuses[letter] ?? "modified"),
      parts: letter === "T" ? 2 : 1,
    });
  }

  return files;
}

export function changedFiles(
  diff: string,
  nameStatus: ReadonlyArray<string>,
): ReadonlyArray<ForgeItemFile> {
  const sections = diff.split(/^diff --git /m).slice(1);
  let at = 0;

  return namedFiles(nameStatus).map(({ parts, ...file }) => {
    const section = sections.slice(at, (at += parts)).join("");
    const hunks = /^@@ /m.exec(section);
    const patch = hunks && parts === 1 ? section.slice(hunks.index).trimEnd() : null;
    const lines = patch === null ? [] : patchLines(patch);

    return {
      ...file,
      additions: lines.filter(({ kind }) => kind === "added").length,
      deletions: lines.filter(({ kind }) => kind === "removed").length,
      patch,
    };
  });
}
