import type {
  ForgeEventKind,
  ForgeItemKind,
  ForgeProvider,
  ForgeReviewVerdict,
} from "@chef/domain";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconDone } from "@pixilui/icons/react/done";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFailed } from "@pixilui/icons/react/failed";
import { IconGitCommit } from "@pixilui/icons/react/git-commit";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconIssue } from "@pixilui/icons/react/issue";
import { IconLink } from "@pixilui/icons/react/link";
import { IconMilestone } from "@pixilui/icons/react/milestone";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconPullRequestClosed } from "@pixilui/icons/react/pull-request-closed";
import { IconReveal } from "@pixilui/icons/react/reveal";
import { IconTag } from "@pixilui/icons/react/tag";
import { IconUserRemove } from "@pixilui/icons/react/user-remove";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { Ago, LabelBadge, Person } from "./item-parts";

type EventIcon = { Icon: typeof IconTag; color?: string };

const eventIcons: Record<ForgeEventKind, EventIcon> = {
  committed: { Icon: IconGitCommit },
  labeled: { Icon: IconTag },
  unlabeled: { Icon: IconTag },
  assigned: { Icon: IconHandoff },
  unassigned: { Icon: IconUserRemove },
  "review-requested": { Icon: IconReveal },
  closed: { Icon: IconPullRequestClosed, color: "text-destructive" },
  reopened: { Icon: IconPullRequest, color: "text-diff-added-foreground" },
  merged: { Icon: IconGitMerge, color: "text-chart-2" },
  ready: { Icon: IconPullRequest, color: "text-diff-added-foreground" },
  draft: { Icon: IconPullRequest },
  "force-pushed": { Icon: IconGitCommit },
  renamed: { Icon: IconEdit },
  milestoned: { Icon: IconMilestone },
  referenced: { Icon: IconLink },
  note: { Icon: IconInfo },
};

const verdictIcons: Record<ForgeReviewVerdict, EventIcon> = {
  approved: { Icon: IconDone, color: "text-diff-added-foreground" },
  "changes-requested": { Icon: IconFailed, color: "text-destructive" },
  commented: { Icon: IconChat },
  dismissed: { Icon: IconFailed },
};

export const verdictLabels: Record<ForgeReviewVerdict, string> = {
  approved: "approved these changes",
  "changes-requested": "requested changes",
  commented: "reviewed",
  dismissed: "left a review that was dismissed",
};

function eventIcon(event: ForgeEventKind, kind: ForgeItemKind): EventIcon {
  if (kind === "issue" && event === "closed") return { Icon: IconDone };
  if (kind === "issue" && event === "reopened")
    return { Icon: IconIssue, color: "text-diff-added-foreground" };

  return eventIcons[event];
}

const Strong = ({ children }: { children: ReactNode }) => (
  <span className="weight-semibold wrap-break-word text-foreground">{children}</span>
);

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded-control bg-muted px-1.5 py-0.5 font-mono text-caption text-foreground">
    {children}
  </code>
);

type EventCopy = {
  event: ForgeEventKind;
  provider: ForgeProvider;
  author: string | null;
  viewer: string;
  detail: string | null;
  commit?: string;
  labelName?: string;
  labelColor?: string;
};

function eventCopy({
  event,
  provider,
  author,
  viewer,
  detail,
  commit,
  labelName,
  labelColor = "",
}: EventCopy): ReactNode {
  const who = detail === viewer ? "you" : <Strong>{detail ?? "someone"}</Strong>;
  const suffix = detail ? ` ${detail}` : "";

  switch (event) {
    case "committed":
      return provider === "github" ? (
        <>
          {"pushed "}
          <Code>{commit}</Code> <Strong>{detail}</Strong>
        </>
      ) : (
        `pushed${suffix || " new commits"}`
      );
    case "labeled":
    case "unlabeled":
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {event === "labeled" ? "added" : "removed"}
          {labelName === undefined ? (
            <Strong>{detail ?? "a label"}</Strong>
          ) : (
            <LabelBadge name={labelName} color={labelColor} />
          )}
        </span>
      );
    case "assigned":
      return detail !== null && detail === author ? "took this on" : <>assigned {who}</>;
    case "unassigned":
      return <>unassigned {who}</>;
    case "review-requested":
      return <>asked {who} to review</>;
    case "closed":
      return `closed this${suffix}`;
    case "reopened":
      return `reopened this${suffix}`;
    case "merged":
      return provider === "github" && detail ? (
        <>
          {"merged this into "}
          <Code>{detail}</Code>
        </>
      ) : (
        `merged this${suffix}`
      );
    case "ready":
      return "marked this as ready for review";
    case "draft":
      return "turned this back into a draft";
    case "force-pushed":
      return detail ? (
        <>
          {"force-pushed "}
          <Code>{detail}</Code>
        </>
      ) : (
        "force-pushed the branch"
      );
    case "renamed":
      return (
        <>
          changed the title to <Strong>{detail}</Strong>
        </>
      );
    case "milestoned":
      return (
        <>
          added this to <Strong>{detail ?? "a milestone"}</Strong>
        </>
      );
    case "referenced":
      return (
        <>
          mentioned this in <Strong>{detail ?? "another item"}</Strong>
        </>
      );
    case "note":
      return detail ?? "updated this";
  }
}

function EventLine({
  icon,
  timestamp,
  now,
  children,
}: {
  icon: ReactNode;
  timestamp: string;
  now: number;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 text-body text-muted-foreground">
      <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>
      <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">{children}</p>
      <span className="shrink-0 text-caption">
        <Ago timestamp={timestamp} now={now} />
      </span>
    </div>
  );
}

export function TimelineEventView({
  itemKind,
  timestamp,
  now,
  ...copy
}: EventCopy & { itemKind: ForgeItemKind; timestamp: string; now: number }) {
  const { Icon, color = "" } = eventIcon(copy.event, itemKind);

  return (
    <EventLine
      icon={<Icon aria-hidden="true" className={`size-4 ${color}`} />}
      timestamp={timestamp}
      now={now}
    >
      <Person name={copy.author} />
      <span className="min-w-0">{eventCopy(copy)}</span>
    </EventLine>
  );
}

export function VerdictEventView({
  verdict,
  author,
  timestamp,
  now,
}: {
  verdict: ForgeReviewVerdict;
  author: string | null;
  timestamp: string;
  now: number;
}) {
  const { Icon, color = "" } = verdictIcons[verdict];

  return (
    <EventLine
      icon={<Icon aria-hidden="true" className={`size-4 ${color}`} />}
      timestamp={timestamp}
      now={now}
    >
      <Person name={author} />
      <span>{verdictLabels[verdict]}</span>
    </EventLine>
  );
}

export function MissionEventView({
  missionId,
  missionName,
  agentName,
  agentIcon,
  timestamp,
  now,
}: {
  missionId: string;
  missionName: string;
  agentName?: string;
  agentIcon?: ReactNode;
  timestamp: string;
  now: number;
}) {
  return (
    <EventLine
      icon={agentIcon ?? <IconGitFork aria-hidden="true" className="size-4" />}
      timestamp={timestamp}
      now={now}
    >
      <span>
        {agentName === undefined
          ? "You started a mission"
          : `You started a mission with ${agentName}`}
      </span>
      <Link
        to="/missions/$missionId"
        params={{ missionId }}
        className="min-w-0 truncate weight-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {missionName}
      </Link>
    </EventLine>
  );
}
