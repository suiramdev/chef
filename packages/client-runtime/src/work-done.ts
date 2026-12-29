import type {
  ForgeItemTarget,
  GitHubBranch,
  PromptMention,
  PullRequest,
  Repository,
  WorkspacePullRequest,
} from "@chef/domain";

import { forgeCopy } from "./forge-copy";

export type AgentMessage = { text: string; mentions: ReadonlyArray<PromptMention> };

export type Branches = { head: GitHubBranch; base: GitHubBranch };

export function isOpen(pullRequest: PullRequest): boolean {
  return pullRequest.state === "open" || pullRequest.state === "draft";
}

export function creatableBranches({
  result,
}: Pick<WorkspacePullRequest, "result">): Branches | undefined {
  return result.status === "none" &&
    result.base !== null &&
    (result.base.repository !== result.head.repository || result.base.branch !== result.head.branch)
    ? { head: result.head, base: result.base }
    : undefined;
}

export type WorkDoneSuggestion =
  | { type: "open"; branches: Branches }
  | { type: "fix-conflicts"; pullRequest: PullRequest }
  | { type: "mark-ready"; pullRequest: PullRequest; target: ForgeItemTarget }
  | { type: "squash"; pullRequest: PullRequest };

export function workDoneSuggestion(entry: WorkspacePullRequest): WorkDoneSuggestion | undefined {
  if (entry.result.status !== "found") {
    const branches = entry.changed ? creatableBranches(entry) : undefined;

    return branches && { type: "open", branches };
  }

  const { pullRequest } = entry.result;

  if (!isOpen(pullRequest)) return undefined;

  if (pullRequest.mergeable === "conflicting" || pullRequest.mergeState === "dirty")
    return { type: "fix-conflicts", pullRequest };

  if (pullRequest.state === "draft")
    return entry.provider && pullRequest.baseRepository
      ? {
          type: "mark-ready",
          pullRequest,
          target: {
            provider: entry.provider,
            hostname: new URL(pullRequest.url).hostname,
            repository: pullRequest.baseRepository,
            kind: "pull-request",
            number: pullRequest.number,
          },
        }
      : undefined;

  return pullRequest.mergeMethods.includes("squash") ? { type: "squash", pullRequest } : undefined;
}

export function workDoneStep(entry: WorkspacePullRequest, suggestion: WorkDoneSuggestion): string {
  const subject =
    suggestion.type === "open" ? suggestion.branches.head.branch : suggestion.pullRequest.number;

  return `${entry.repositoryId}:${suggestion.type}:${subject}`;
}

export type MergedPullRequest = Pick<WorkspacePullRequest, "repositoryId" | "provider"> & {
  pullRequest: PullRequest;
};

export function mergedMission(
  entries: ReadonlyArray<WorkspacePullRequest>,
): ReadonlyArray<MergedPullRequest> {
  const unfinished = entries.some(({ changed, result }) =>
    result.status === "found" ? isOpen(result.pullRequest) : changed,
  );

  if (unfinished) return [];

  return entries.flatMap(({ repositoryId, provider, result }) =>
    result.status === "found" && result.pullRequest.state === "merged"
      ? [{ repositoryId, provider, pullRequest: result.pullRequest }]
      : [],
  );
}

export function mergedStep(merged: ReadonlyArray<MergedPullRequest>): string {
  return merged
    .map(({ repositoryId, pullRequest }) => `${repositoryId}:${pullRequest.number}`)
    .sort()
    .join(",");
}

export function openPullRequestPrompt(
  { head, base }: Branches,
  provider: WorkspacePullRequest["provider"],
  repository: Pick<Repository, "id" | "name">,
): AgentMessage {
  const mention = `@${repository.name}`;
  const { request } = forgeCopy(provider);
  const intro = `Open a ${request} for the work in `;

  return {
    text: `${intro}${mention}. Commit any of this mission's work that isn't committed yet, push the current branch to ${head.repository}:${head.branch}, then open a ${request} into ${base.repository}:${base.branch}. Write its title and description from the changes it contains, and follow the repository's ${request} template if it has one.`,
    mentions: [
      {
        start: intro.length,
        end: intro.length + mention.length,
        target: { type: "repository", repositoryId: repository.id },
      },
    ],
  };
}

export function conflictFixPrompt(
  pullRequest: PullRequest,
  repository: Pick<Repository, "id" | "name">,
): AgentMessage {
  const mention = `@${repository.name}`;
  const intro = `Resolve the merge conflicts of pull request #${pullRequest.number} in `;
  const source = pullRequest.baseRepository
    ? `${pullRequest.baseRepository}'s ${pullRequest.baseBranch}`
    : pullRequest.baseBranch;

  return {
    text: `${intro}${mention}. Merge the latest ${source} into ${pullRequest.headBranch}, resolve every conflict while keeping the intent of both sides, and run the checks that cover the files you touched. Then commit the merge and push ${pullRequest.headBranch} so the pull request updates.`,
    mentions: [
      {
        start: intro.length,
        end: intro.length + mention.length,
        target: { type: "repository", repositoryId: repository.id },
      },
    ],
  };
}
