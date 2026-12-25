export type PatchLine = {
  kind: "context" | "added" | "removed";
  oldNumber: number;
  newNumber: number;
  text: string;
};

const kinds: Partial<Record<string, PatchLine["kind"]>> = {
  " ": "context",
  "+": "added",
  "-": "removed",
};

export function patchLines(patch: string): ReadonlyArray<PatchLine> {
  const lines: PatchLine[] = [];
  let oldNumber = 0;
  let newNumber = 0;

  for (const text of patch.split("\n")) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);

    if (header) {
      oldNumber = Number(header[1]);
      newNumber = Number(header[2]);

      continue;
    }

    const kind = kinds[text.charAt(0)];

    if (!kind) continue;
    lines.push({ kind, oldNumber, newNumber, text });

    if (kind !== "added") oldNumber++;
    if (kind !== "removed") newNumber++;
  }

  return lines;
}

export function findPatchLine(
  lines: ReadonlyArray<PatchLine>,
  side: "old" | "new",
  number: number,
): PatchLine | undefined {
  return lines.find((line) =>
    side === "old"
      ? line.kind !== "added" && line.oldNumber === number
      : line.kind !== "removed" && line.newNumber === number,
  );
}
