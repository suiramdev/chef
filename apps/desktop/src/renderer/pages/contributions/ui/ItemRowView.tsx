import { formatCompactRelativeTime, formatFullDate } from "@chef/client-runtime/relative-time";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconMergeConflict } from "@pixilui/icons/react/merge-conflict";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { CheckStateIcon } from "../../../shared/ui/check-state";
import { Ago, ForgeLogo, ItemStateIcon } from "./item-parts";

import "./contributions.css";

type Checks = "pending" | "success" | "failure";

const checkSignals: Record<Checks, { label: string; color: string }> = {
  pending: { label: "Running", color: "text-diff-modified-foreground" },
  success: { label: "Passed", color: "text-diff-added-foreground" },
  failure: { label: "Failed", color: "text-destructive" },
};

function Signal({ color = "", children }: { color?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${color}`}>{children}</span>
  );
}

export function MissionSignalView({
  count,
  working,
  agentIcon,
}: {
  count: number;
  working?: string;
  agentIcon?: ReactNode;
}) {
  if (working === undefined)
    return (
      <Signal>
        <IconGitFork still aria-hidden="true" className="size-3.5" />
        <span className="sr-only">{count === 1 ? "Has a mission" : `Has ${count} missions`}</span>
      </Signal>
    );

  return (
    <Signal color="text-foreground">
      {agentIcon ?? <IconGitFork still aria-hidden="true" className="size-3.5" />}
      {working}
    </Signal>
  );
}

function Signals({
  mission,
  review,
  checks,
  conflicting,
  comments,
  updated,
  now,
}: {
  mission?: ReactNode;
  review: "approved" | "changes-requested" | "review-required" | null;
  checks: Checks | null;
  conflicting: boolean;
  comments: number;
  updated: string;
  now: number;
}) {
  const check = checks && checkSignals[checks];

  return (
    <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-caption text-muted-foreground tabular-nums">
      {mission}
      {review === "changes-requested" && (
        <Signal color="text-destructive">
          <IconWarning still aria-hidden="true" className="size-3.5" />
          Changes requested
        </Signal>
      )}
      {review === "approved" && (
        <Signal color="text-diff-added-foreground">
          <IconCheck still aria-hidden="true" className="size-3.5" />
          Approved
        </Signal>
      )}
      {checks && check && (
        <Signal color={check.color}>
          <CheckStateIcon still state={checks} className="size-3.5" />
          <span className="sr-only">Checks: </span>
          {check.label}
        </Signal>
      )}
      {conflicting && (
        <Signal color="text-destructive">
          <IconMergeConflict still aria-hidden="true" className="size-3.5" />
          Conflicts
        </Signal>
      )}
      {comments > 0 && (
        <Signal>
          <IconChat still aria-hidden="true" className="size-3.5" />
          {comments}
          <span className="sr-only">{comments === 1 ? " comment" : " comments"}</span>
        </Signal>
      )}
      <WithTooltip label={`Updated ${formatFullDate(updated)}`}>
        <time dateTime={updated} className="min-w-7 text-end">
          <span className="sr-only">Updated </span>
          {formatCompactRelativeTime(updated, now)}
        </time>
      </WithTooltip>
    </span>
  );
}

export function ItemRowView({
  itemId,
  title,
  stateLabel,
  kind,
  state,
  draft = false,
  provider,
  reference,
  created,
  author,
  labels,
  moreLabels = 0,
  mission,
  review = null,
  checks = null,
  conflicting = false,
  comments = 0,
  updated,
  now,
  focusable,
  onOpen,
}: Pick<ComponentProps<typeof ItemStateIcon>, "kind" | "state"> &
  Pick<ComponentProps<typeof ForgeLogo>, "provider"> &
  Partial<Omit<ComponentProps<typeof Signals>, "updated" | "now">> & {
    itemId: string;
    title: string;
    stateLabel: string;
    draft?: boolean;
    reference: string;
    created: string;
    author?: string;
    labels?: ReactNode;
    moreLabels?: number;
    updated: string;
    now: number;
    focusable: boolean;
    onOpen(): void;
  }) {
  return (
    <li>
      <Link
        to="/contributions/$itemId"
        params={{ itemId }}
        data-item-row={itemId}
        tabIndex={focusable ? 0 : -1}
        onClick={onOpen}
        className="flex w-full flex-col gap-x-6 gap-y-1.5 rounded-control px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-ring @3xl:flex-row @3xl:items-center"
      >
        <span className="flex min-w-0 flex-1 items-start gap-3">
          <ItemStateIcon kind={kind} state={state} draft={draft} className="mt-0.5 size-4" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate text-body weight-semibold">
                <span className="sr-only">{`${stateLabel}: `}</span>
                {title}
              </span>
              {labels}
              {moreLabels > 0 && (
                <span className="text-caption text-muted-foreground">
                  {`+${moreLabels}`}
                  <span className="sr-only"> more labels</span>
                </span>
              )}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
              <ForgeLogo provider={provider} />
              <span className="min-w-0 truncate tabular-nums">{reference}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">
                <Ago timestamp={created} now={now} verb={draft ? "draft opened" : "opened"} />
                {author && ` by ${author}`}
              </span>
            </span>
          </span>
        </span>
        <span className="ps-7 @3xl:ps-0">
          <Signals
            mission={mission}
            review={review}
            checks={checks}
            conflicting={conflicting}
            comments={comments}
            updated={updated}
            now={now}
          />
        </span>
      </Link>
    </li>
  );
}
