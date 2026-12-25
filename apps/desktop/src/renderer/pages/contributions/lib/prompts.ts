import type { AiFinding, ForgeItemDetail, PromptMention, Repository } from "@chef/domain";

import { forgeItemReference, forgeItemTarget } from "../../../shared/lib/forge";
import { forgeCopy } from "../../../shared/lib/forge-copy";
import { findingPlace } from "./ai-review";
import { listNames } from "./names";

export type ItemPrompt = { text: string; mentions: ReadonlyArray<PromptMention> };

const titleLimit = 1024;

function tagged(item: ForgeItemDetail, before: string, after: string): ItemPrompt {
  const mention = `${forgeItemReference(item)} ${item.title}`;
  const start = before.length;

  return {
    text: `${before}${mention}${after}`,
    mentions: [
      {
        start,
        end: start + mention.length,
        target: {
          type: "forge-item",
          ...forgeItemTarget(item),
          title: item.title.slice(0, titleLimit),
          state: item.state,
          draft: item.pullRequest?.state === "draft",
        },
      },
    ],
  };
}

export function startPrompt(item: ForgeItemDetail): ItemPrompt {
  return item.kind === "issue"
    ? tagged(
        item,
        "Work on ",
        `\nRead the issue and its comments, then open a ${forgeCopy(item.provider).request} that closes it.`,
      )
    : tagged(
        item,
        "Continue ",
        "\nRead its description and review comments, make the changes and push to its branch.",
      );
}

export function fixChecksPrompt(item: ForgeItemDetail, jobs: ReadonlyArray<string>): ItemPrompt {
  const failed =
    jobs.length === 1 ? `The job ${jobs[0]} failed.` : `The jobs ${listNames(jobs)} failed.`;

  return tagged(
    item,
    "Fix the checks of ",
    `\n${failed} Read ${jobs.length === 1 ? "its log" : "their logs"}, fix the cause and push to its branch.`,
  );
}

export function fixFindingsPrompt(
  item: ForgeItemDetail,
  headCommit: string,
  findings: ReadonlyArray<AiFinding>,
): ItemPrompt {
  const listed = findings.map(
    (finding) =>
      `- ${findingPlace(finding)} (${finding.severity}, ${finding.state}): ${finding.title}\n  ${finding.problem}\n  Suggestion: ${finding.suggestion}`,
  );

  return tagged(
    item,
    "Fix these AI review findings of ",
    `\nThey were found on commit ${headCommit.slice(0, 7)}. Check that each one is real, fix it and push to its branch.\n\n${listed.join("\n")}`,
  );
}

export function resolveConflictsPrompt(
  item: ForgeItemDetail,
  { baseBranch, headBranch }: { baseBranch: string; headBranch: string },
): ItemPrompt {
  return tagged(
    item,
    "Resolve the conflicts of ",
    `\nMerge ${baseBranch} into ${headBranch}, resolve the conflicts and push to its branch.`,
  );
}

export function withRepository(
  { text, mentions }: ItemPrompt,
  { id, name }: Pick<Repository, "id" | "name">,
): ItemPrompt {
  const at = mentions[0]?.end ?? text.length;
  const start = at + " in ".length;
  const mention = `@${name}`;

  return {
    text: `${text.slice(0, at)} in ${mention}${text.slice(at)}`,
    mentions: [
      ...mentions,
      {
        start,
        end: start + mention.length,
        target: { type: "repository", repositoryId: id },
      },
    ],
  };
}
