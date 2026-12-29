import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { DetailSection } from "./ChoiceSectionView";
import { ItemStateIcon, Person, PersonAvatar } from "./item-parts";

export type ReviewerState = "waiting" | "approved" | "changes-requested" | "commented";

const reviewerStates: Record<ReviewerState, { label: string; color: string }> = {
  waiting: { label: "Waiting", color: "text-muted-foreground" },
  approved: { label: "Approved", color: "text-diff-added-foreground" },
  "changes-requested": { label: "Changes requested", color: "text-destructive" },
  commented: { label: "Commented", color: "text-muted-foreground" },
};

export function ReviewersView({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-2">{children}</ul>;
}

export function ReviewerView({
  name,
  viewer,
  state,
}: {
  name: string;
  viewer: string;
  state: ReviewerState;
}) {
  const { label, color } = reviewerStates[state];

  return (
    <li className="flex min-w-0 items-center justify-between gap-2 text-sm">
      <Person name={name} viewer={viewer} you />
      <span className={`inline-flex shrink-0 items-center gap-1 text-xs ${color}`}>
        {state === "approved" && <IconCheck aria-hidden="true" className="size-3.5" />}
        {label}
      </span>
    </li>
  );
}

export function MissionsView({ count, children }: { count: number; children?: ReactNode }) {
  return (
    <DetailSection title={count === 1 ? "Mission" : "Missions"}>
      {count === 0 ? (
        <p className="text-sm text-muted-foreground">No agent is on this yet</p>
      ) : (
        <ul className="-mx-2 flex flex-col">{children}</ul>
      )}
    </DetailSection>
  );
}

export function MissionLinkView({
  missionId,
  name,
  status,
  working = false,
  badges,
  agentIcon,
}: {
  missionId: string;
  name: string;
  status: string;
  working?: boolean;
  badges?: ReactNode;
  agentIcon?: ReactNode;
}) {
  return (
    <li>
      <Link
        to="/missions/$missionId"
        params={{ missionId }}
        className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
      >
        {agentIcon ?? <IconGitFork aria-hidden="true" className="size-5 shrink-0" />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{name}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            {working && <Spinner role={undefined} aria-hidden className="size-3" />}
            {status}
          </span>
          {badges}
        </span>
        <IconArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}

export function LinkedView({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children?: ReactNode;
}) {
  return (
    <DetailSection title={title}>
      {children ? (
        <ul className="-mx-2 flex flex-col">{children}</ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </DetailSection>
  );
}

export function LinkedItemView({
  itemId,
  title,
  reference,
  kind,
  state,
  draft = false,
}: {
  itemId: string;
  title: string;
  reference: string;
  kind: "pull-request" | "issue";
  state: "open" | "merged" | "closed";
  draft?: boolean;
}) {
  return (
    <li>
      <Link
        to="/contributions/$itemId"
        params={{ itemId }}
        className="flex min-w-0 items-start gap-2 rounded-lg px-2 py-1.5 text-sm outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ItemStateIcon kind={kind} state={state} draft={draft} className="mt-0.5 size-4" />
        <span className="min-w-0 wrap-break-word">
          {title}{" "}
          <span className="text-muted-foreground">
            {reference}
            {state !== "open"
              ? ` · ${state === "merged" ? "Merged" : "Closed"}`
              : draft
                ? " · Draft"
                : ""}
          </span>
        </span>
      </Link>
    </li>
  );
}

export function ParticipantsView({ names }: { names: ReadonlyArray<string> }) {
  return (
    <DetailSection title="Taking part">
      <ul className="flex flex-wrap gap-1">
        {names.map((name) => (
          <li key={name}>
            <Tooltip>
              <TooltipTrigger render={<span className="inline-flex" />}>
                <PersonAvatar name={name} />
                <span className="sr-only">{name}</span>
              </TooltipTrigger>
              <TooltipContent>{name}</TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    </DetailSection>
  );
}

export function FieldsView({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col">{children}</div>;
}

export function ItemDetailsView({
  collapsible,
  expanded,
  summary,
  children,
  onExpandedChange,
}: {
  collapsible: boolean;
  expanded: boolean;
  summary: string;
  children: ReactNode;
  onExpandedChange(expanded: boolean): void;
}) {
  return (
    <Collapsible
      open={!collapsible || expanded}
      onOpenChange={onExpandedChange}
      render={<div className={collapsible ? "min-w-0 rounded-xl border px-4" : "min-w-0"} />}
    >
      {collapsible && (
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="flex w-full min-w-0 cursor-pointer items-center gap-2 py-3 text-start text-sm outline-none focus-visible:outline-2 focus-visible:outline-ring"
            />
          }
        >
          <span className="font-medium">Details</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{summary}</span>
          <IconDisclosure aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </CollapsibleTrigger>
      )}
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
