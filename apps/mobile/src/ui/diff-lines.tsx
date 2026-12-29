import type { PatchLine } from "@chef/client-runtime/patch-lines";
import { useState } from "react";

import { DiffGroupView, DiffLinesView, DiffLineView } from "./diff-lines-view";

export { LineCount } from "./diff-lines-view";

const page = 400;

export function DiffLines({
  lines,
  onLine,
  under,
}: {
  readonly lines: ReadonlyArray<PatchLine>;
  readonly onLine?: (line: PatchLine) => void;
  readonly under?: (line: PatchLine) => React.ReactNode;
}) {
  const [shown, setShown] = useState(page);
  const visible = lines.slice(0, shown);

  const groups: Array<{ readonly lines: Array<PatchLine>; readonly note: React.ReactNode }> = [];
  let group: Array<PatchLine> = [];

  for (const line of visible) {
    group.push(line);
    const note = under?.(line);

    if (!note) continue;
    groups.push({ lines: group, note });
    group = [];
  }

  if (group.length > 0) groups.push({ lines: group, note: null });

  return (
    <DiffLinesView
      more={Math.min(page, Math.max(0, lines.length - shown))}
      onMore={() => setShown((count) => count + page)}
    >
      {groups.map(({ lines: part, note }, index) => (
        <DiffGroupView key={index} note={note}>
          {part.map((line, at) => {
            const before = part[at - 1];

            return (
              <DiffLineView
                key={`${line.kind}${line.oldNumber}:${line.newNumber}`}
                kind={line.kind}
                number={line.kind === "removed" ? line.oldNumber : line.newNumber}
                text={line.text.slice(1)}
                gap={
                  before !== undefined &&
                  line.newNumber - before.newNumber > 1 &&
                  line.oldNumber - before.oldNumber > 1
                }
                onPress={onLine && (() => onLine(line))}
              />
            );
          })}
        </DiffGroupView>
      ))}
    </DiffLinesView>
  );
}
