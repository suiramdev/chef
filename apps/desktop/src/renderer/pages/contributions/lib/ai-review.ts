import type { AiFinding, AiFindingSeverity, ForgeItemFile, ForgeReviewComment } from "@chef/domain";
import { patchLines, type PatchLine } from "@chef/domain/patch-lines";

const ranks: Record<AiFindingSeverity, number> = { blocker: 0, major: 1, minor: 2 };

export const bySeverity = (findings: ReadonlyArray<AiFinding>): ReadonlyArray<AiFinding> =>
  findings.toSorted((left, right) => ranks[left.severity] - ranks[right.severity]);

export const findingPlace = ({ path, startLine, endLine }: AiFinding): string =>
  `${path}:${startLine === endLine ? startLine : `${startLine}-${endLine}`}`;

export function findingLine(
  lines: ReadonlyArray<PatchLine>,
  { startLine, endLine }: Pick<AiFinding, "startLine" | "endLine">,
): PatchLine | undefined {
  return lines.findLast(
    (line) => line.kind !== "removed" && line.newNumber >= startLine && line.newNumber <= endLine,
  );
}

export function commentText(finding: AiFinding): string {
  return [
    finding.problem,
    finding.suggestion,
    ...(finding.unverifiedReason ? [`Not checked: ${finding.unverifiedReason}`] : []),
  ].join("\n\n");
}

export const summaryText = (finding: AiFinding): string =>
  `\`${findingPlace(finding)}\`\n\n${commentText(finding)}`;

export function commentPlace(
  finding: AiFinding,
  files: ReadonlyArray<ForgeItemFile>,
): Omit<ForgeReviewComment, "body"> | undefined {
  const file = files.find(({ path }) => path === finding.path);
  const line = file?.patch ? findingLine(patchLines(file.patch), finding) : undefined;

  return (
    file &&
    line && {
      path: file.path,
      originalPath: file.originalPath,
      line: line.newNumber,
      otherLine: line.kind === "context" ? line.oldNumber : null,
      side: "new",
    }
  );
}
