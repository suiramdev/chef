import type { PullRequest, PullRequestMergeMethod } from "@chef/domain";

export const mergeMethods: Record<
  PullRequestMergeMethod,
  { action: string; description: (base: string) => string }
> = {
  squash: {
    action: "Squash and merge",
    description: (base) => `Combine every commit into one commit on ${base}.`,
  },
  merge: {
    action: "Create a merge commit",
    description: (base) => `Keep every commit and add a merge commit to ${base}.`,
  },
  rebase: {
    action: "Rebase and merge",
    description: (base) => `Replay each commit onto ${base} without a merge commit.`,
  },
};

export function mergeBlocker(
  pullRequest: Pick<
    PullRequest,
    "state" | "mergeable" | "mergeState" | "mergeMethods" | "baseBranch" | "baseRepository"
  >,
  forge: string,
): string | undefined {
  if (pullRequest.state === "draft")
    return `Mark this draft ready for review on ${forge} before merging.`;

  if (pullRequest.mergeable === "conflicting" || pullRequest.mergeState === "dirty")
    return `Resolve the conflicts with ${pullRequest.baseBranch} before merging.`;

  return pullRequest.mergeMethods.length === 0
    ? `${pullRequest.baseRepository ?? "The base repository"} allows no merge method.`
    : undefined;
}

export const mergeWarnings = (
  forge: string,
): Partial<Record<PullRequest["mergeState"], string>> => ({
  blocked: `${forge} reports missing required reviews or checks. It refuses the merge unless you can bypass branch protection.`,
  unstable: "Some checks aren't passing.",
  behind: "This branch is behind its base branch.",
});
