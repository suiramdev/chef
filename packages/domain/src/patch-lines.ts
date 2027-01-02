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

const isChanged = ({ kind }: PatchLine) => kind !== "context";

export function linesBetween(
  lines: ReadonlyArray<PatchLine>,
  start: number,
  end: number,
): ReadonlyArray<PatchLine> {
  const replaced = lines.some(({ kind, newNumber }) => kind === "added" && newNumber === end + 1);

  return lines.filter(
    ({ kind, newNumber }) =>
      newNumber >= start &&
      (newNumber <= end || (kind === "removed" && newNumber === end + 1 && !replaced)),
  );
}

export function linesOutside(
  lines: ReadonlyArray<PatchLine>,
  covered: ReadonlyArray<PatchLine>,
): ReadonlyArray<PatchLine> {
  const key = ({ kind, oldNumber, newNumber }: PatchLine) => `${kind}:${oldNumber}:${newNumber}`;
  const known = new Set(covered.map(key));

  return lines.filter((line) => isChanged(line) && !known.has(key(line)));
}

export function movedLines(
  lines: ReadonlyArray<PatchLine>,
  wanted: ReadonlyArray<PatchLine>,
): ReadonlyArray<PatchLine> | undefined {
  const changes = wanted.filter(isChanged);
  const [first] = changes;

  if (!first) return undefined;
  const present = lines.filter(isChanged);
  const at = present.findIndex((_, index) =>
    changes.every(({ text }, offset) => present[index + offset]?.text === text),
  );

  const from = present[at];
  const to = present[at + changes.length - 1];

  if (!from || !to) return undefined;
  const before = wanted.indexOf(first);
  const after = [...wanted].reverse().findIndex(isChanged);

  return lines.slice(Math.max(0, lines.indexOf(from) - before), lines.indexOf(to) + after + 1);
}

export function linesPatch(lines: ReadonlyArray<PatchLine>): string {
  const hunks: PatchLine[][] = [];

  for (const line of lines) {
    const hunk = hunks.at(-1);
    const previous = hunk?.at(-1);

    if (
      previous &&
      line.oldNumber === previous.oldNumber + (previous.kind === "added" ? 0 : 1) &&
      line.newNumber === previous.newNumber + (previous.kind === "removed" ? 0 : 1)
    )
      hunk?.push(line);
    else hunks.push([line]);
  }

  return hunks
    .flatMap((hunk) => {
      const oldCount = hunk.filter(({ kind }) => kind !== "added").length;
      const newCount = hunk.filter(({ kind }) => kind !== "removed").length;

      return [
        `@@ -${hunk[0]?.oldNumber ?? 0},${oldCount} +${hunk[0]?.newNumber ?? 0},${newCount} @@`,
        ...hunk.map(({ text }) => text),
      ];
    })
    .join("\n");
}
