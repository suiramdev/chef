import type {
  AiFinding,
  AiFindingSeverity,
  AiReview,
  ForgeItemFile,
  ForgeReviewComment,
} from "@chef/domain";

import { findPatchLine, patchLines, type PatchLine } from "./patch";

const ranks: Record<AiFindingSeverity, number> = { blocker: 0, major: 1, minor: 2 };

export const bySeverity = (findings: ReadonlyArray<AiFinding>): ReadonlyArray<AiFinding> =>
  findings.toSorted((left, right) => ranks[left.severity] - ranks[right.severity]);

export const isOpenFinding = ({ state }: AiFinding): boolean =>
  state === "confirmed" || state === "unverified";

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

const fenced = (text: string) => {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);

  return `${fence}\n${text}\n${fence}`;
};

export function findingText(finding: AiFinding): string {
  return [
    `**${finding.title}** (${finding.severity}, ${finding.state})`,
    finding.problem,
    `**Suggestion:** ${finding.suggestion}`,
    ...(finding.rule ? [`**Rule:** ${finding.rule}`] : []),
    ...(finding.evidence
      ? [`**Evidence:**\n\n${fenced(`$ ${finding.evidence.command}\n${finding.evidence.output}`)}`]
      : []),
    ...(finding.unverifiedReason ? [`**Not checked:** ${finding.unverifiedReason}`] : []),
  ].join("\n\n");
}

export type AiReviewPublication = {
  body: string;
  comments: ReadonlyArray<ForgeReviewComment>;
};

export function aiReviewPublication(
  review: AiReview,
  findings: ReadonlyArray<AiFinding>,
  files: ReadonlyArray<ForgeItemFile>,
): AiReviewPublication {
  const comments: ForgeReviewComment[] = [];
  const elsewhere: AiFinding[] = [];

  for (const finding of bySeverity(findings)) {
    const file = files.find(({ path }) => path === finding.path);
    const lines = file?.patch ? patchLines(file.patch) : [];
    const found = findingLine(lines, finding);

    if (file && found && findPatchLine(lines, "new", found.newNumber))
      comments.push({
        path: file.path,
        originalPath: file.originalPath,
        line: found.newNumber,
        otherLine: found.kind === "context" ? found.oldNumber : null,
        side: "new",
        body: findingText(finding),
      });
    else elsewhere.push(finding);
  }

  const body = [
    `AI review by ${review.agent.name} of ${review.headCommit.slice(0, 7)}.`,
    ...(review.result ? [review.result.summary] : []),
    ...elsewhere.map((finding) => `\`${findingPlace(finding)}\`\n\n${findingText(finding)}`),
  ].join("\n\n");

  return { body, comments };
}
