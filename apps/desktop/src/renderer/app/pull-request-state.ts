import type { PullRequest } from "@chef/domain";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { IconMergeConflict } from "@pixilui/icons/react/merge-conflict";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconPullRequestClosed } from "@pixilui/icons/react/pull-request-closed";

export type PullRequestLook = { label: string; color: string; Icon: typeof IconPullRequest };

export const pullRequestStates: Record<PullRequest["state"], PullRequestLook> = {
  open: { label: "Open", color: "text-diff-added-foreground", Icon: IconPullRequest },
  draft: { label: "Draft", color: "text-muted-foreground", Icon: IconPullRequest },
  merged: { label: "Merged", color: "text-sidebar-primary", Icon: IconGitMerge },
  closed: {
    label: "Closed",
    color: "text-diff-removed-foreground",
    Icon: IconPullRequestClosed,
  },
};

const conflicting: PullRequestLook = {
  label: "Conflicts",
  color: "text-diff-modified-foreground",
  Icon: IconMergeConflict,
};

export function pullRequestLook(pullRequest: Pick<PullRequest, "state" | "mergeable">) {
  const unfinished = pullRequest.state === "open" || pullRequest.state === "draft";

  return unfinished && pullRequest.mergeable === "conflicting"
    ? conflicting
    : pullRequestStates[pullRequest.state];
}
