import type { AgentAvatarId } from "@chef/domain";
import { Speck, type SpeckState } from "@chef/ui/components/speck";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconRepository } from "@pixilui/icons/react/repository";
import type { ReactNode } from "react";

import { AgentAvatarBadge } from "../shared/ui/agent-avatar";
import { pullRequestLook } from "./pull-request-state";

type LookInput = Parameters<typeof pullRequestLook>[0];

export function PullRequestStateView({
  reference,
  state,
  mergeable,
}: {
  reference: string;
  state: LookInput["state"];
  mergeable: LookInput["mergeable"];
}) {
  const { label, color, Icon } = pullRequestLook({ state, mergeable });

  return (
    <span className={`flex shrink-0 items-center gap-1 ${color}`}>
      <Icon aria-hidden="true" className="size-3.5" />
      {reference} {label.toLowerCase()}
    </span>
  );
}

export function WorkspaceRowView({
  repository,
  branch,
  pullRequest,
  url,
}: {
  repository: string;
  branch: string | null;
  pullRequest?: ReactNode;
  url?: string;
}) {
  const details = (
    <>
      <IconRepository
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate weight-semibold">{repository}</span>
          {pullRequest ??
            (branch && <span className="shrink-0 text-muted-foreground">no PR yet</span>)}
        </span>
        <span className="truncate text-muted-foreground">{branch ?? "Current checkout"}</span>
      </span>
    </>
  );

  if (url === undefined) return <div className="flex items-start gap-2 px-1.5 py-1">{details}</div>;

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex items-start gap-2 rounded-control px-1.5 py-1 outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      {details}
      <IconArrowUpRight
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
      />
    </a>
  );
}

const statusWords: Record<SpeckState, string> = {
  idle: "Idle",
  busy: "Working",
  unread: "Finished since you last looked",
  attention: "Waiting for your approval",
};

export function MissionHoverCardView({
  name,
  state,
  elapsed,
  badges,
  ownerName,
  ownerAvatar,
  children,
}: {
  name: string;
  state: SpeckState;
  elapsed: string;
  badges?: ReactNode;
  ownerName?: string;
  ownerAvatar?: AgentAvatarId;
  children?: ReactNode;
}) {
  const tone =
    state === "attention"
      ? "min-w-0 truncate weight-semibold text-diff-modified-foreground"
      : state === "unread"
        ? "min-w-0 truncate weight-semibold text-foreground"
        : "min-w-0 truncate";

  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-caption text-muted-foreground">
        <Speck state={state} />
        <span className={tone}>{statusWords[state]}</span>
        <span className="ml-auto shrink-0 tabular-nums">
          {elapsed === "now" ? "now" : `${elapsed} ago`}
        </span>
      </p>
      <p className="line-clamp-2 weight-semibold">{name}</p>
      {badges}
      {children && (
        <ul aria-label="Repositories" className="-mx-1.5 flex flex-col text-caption">
          {children}
        </ul>
      )}
      {ownerAvatar && (
        <p className="flex items-center gap-1.5 text-caption">
          <AgentAvatarBadge avatar={ownerAvatar} className="size-4" />
          {ownerName}
        </p>
      )}
    </div>
  );
}
