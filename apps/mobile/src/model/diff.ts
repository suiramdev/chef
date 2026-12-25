import type { PatchLine } from "@chef/client-runtime/patch-lines";
import { structuredPatch } from "diff";

const kinds: Readonly<Record<string, PatchLine["kind"]>> = {
  "+": "added",
  "-": "removed",
  " ": "context",
};

export function diffLines(original: string, modified: string): ReadonlyArray<PatchLine> {
  const { hunks } = structuredPatch("a", "b", original, modified, "", "", { context: 3 });

  return hunks.flatMap((hunk) => {
    let oldNumber = hunk.oldStart;
    let newNumber = hunk.newStart;

    return hunk.lines.flatMap((text): ReadonlyArray<PatchLine> => {
      const kind = kinds[text.charAt(0)];

      if (!kind) return [];
      const line = { kind, oldNumber, newNumber, text };

      if (kind !== "added") oldNumber += 1;
      if (kind !== "removed") newNumber += 1;

      return [line];
    });
  });
}
