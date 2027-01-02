import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { formatCompactRelativeTime, formatFullDate } from "@chef/client-runtime/relative-time";
import type { ForgeItem, ForgeItemTarget } from "@chef/domain";
import { Avatar, AvatarFallback } from "@chef/ui/components/avatar";
import { Badge } from "@chef/ui/components/badge";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { IconIssue } from "@pixilui/icons/react/issue";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconPullRequestClosed } from "@pixilui/icons/react/pull-request-closed";
import type { CSSProperties } from "react";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { writeClipboard } from "../../../shared/lib/clipboard";

export type ItemLook = Pick<ForgeItem, "kind" | "provider" | "state" | "draft">;

type ItemState = "open" | "draft" | "merged" | "closed";

const stateLabels: Record<ItemState, string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

const requestIcons: Record<ItemState, { Icon: typeof IconPullRequest; color: string }> = {
  open: { Icon: IconPullRequest, color: "text-diff-added-foreground" },
  draft: { Icon: IconPullRequest, color: "text-muted-foreground" },
  merged: { Icon: IconGitMerge, color: "text-chart-2" },
  closed: { Icon: IconPullRequestClosed, color: "text-destructive" },
};

const badgeColors = { open: "green", draft: "gray", merged: "violet", closed: "red" } as const;

const itemState = ({ state, draft }: Pick<ItemLook, "state" | "draft">): ItemState =>
  state === "open" && draft ? "draft" : state;

export function ItemStateIcon({
  kind,
  state,
  draft,
  className = "size-4",
}: Pick<ItemLook, "kind" | "state" | "draft"> & { className?: string }) {
  if (kind === "issue")
    return (
      <IconIssue
        aria-hidden="true"
        className={`shrink-0 ${className} ${state === "open" ? "text-diff-added-foreground" : "text-muted-foreground"}`}
      />
    );

  const { Icon, color } = requestIcons[itemState({ state, draft })];

  return <Icon aria-hidden="true" className={`shrink-0 ${className} ${color}`} />;
}

export function itemNoun(item: Pick<ItemLook, "kind" | "provider">): string {
  return item.kind === "issue" ? "issue" : forgeCopy(item.provider).request;
}

export function stateLabel(item: ItemLook): string {
  return `${stateLabels[itemState(item)]} ${itemNoun(item)}`;
}

export function ItemStateBadge({ kind, state, draft }: Pick<ItemLook, "kind" | "state" | "draft">) {
  const shown = itemState({ state, draft });

  return (
    <Badge
      variant="solid"
      color={kind === "issue" && shown === "closed" ? "gray" : badgeColors[shown]}
    >
      <ItemStateIcon kind={kind} state={state} draft={draft} className="size-3.5" />
      {stateLabels[shown]}
    </Badge>
  );
}

export function fullReference(item: ForgeItemTarget): string {
  return `${item.repository}${forgeItemReference(item)}`;
}

export function ForgeLogo({ provider }: Pick<ForgeItemTarget, "provider">) {
  return <RepositoryIcon repository={{ provider, avatarUrl: null }} />;
}

export function LabelBadge({ name, color }: { name: string; color: string }) {
  return (
    <Badge variant="outline">
      <LabelDot color={color} />
      {name}
    </Badge>
  );
}

export function LabelDot({ color }: { color: string }) {
  const hex = color.replace(/^#/, "");

  return (
    <span
      aria-hidden="true"
      className="size-2 shrink-0 rounded-full bg-(--label)"
      style={
        {
          "--label": /^[0-9a-f]{6}$/i.test(hex) ? `#${hex}` : "var(--muted-foreground)",
        } as CSSProperties // SAFETY: CSSProperties omits custom properties.
      }
    />
  );
}

function initials(name: string): string {
  const [first = "", second] = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  return (second ? first.charAt(0) + second.charAt(0) : first.slice(0, 2)).toUpperCase() || "?";
}

export function PersonAvatar({ name }: { name: string }) {
  return (
    <Avatar size="sm" aria-hidden="true">
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  );
}

export function Person({
  name,
  viewer,
  you = false,
}: {
  name: string | null;
  viewer?: string;
  you?: boolean;
}) {
  const shown = name ?? "Someone";

  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <PersonAvatar name={shown} />
      <span className="truncate weight-semibold text-foreground">
        {you && name !== null && name === viewer ? `${shown} (you)` : shown}
      </span>
    </span>
  );
}

export function ago(timestamp: string, now: number): string {
  const elapsed = formatCompactRelativeTime(timestamp, now);

  return elapsed === "now" ? "just now" : `${elapsed} ago`;
}

export function Ago({ timestamp, now, verb }: { timestamp: string; now: number; verb?: string }) {
  return (
    <WithTooltip label={formatFullDate(timestamp)}>
      <time dateTime={timestamp} className="whitespace-nowrap">
        {verb ? `${verb} ${ago(timestamp, now)}` : ago(timestamp, now)}
      </time>
    </WithTooltip>
  );
}

export function copyText(text: string, copied: string): void {
  writeClipboard(text).then(
    () => toast.success(copied),
    () => toast.error("Couldn’t copy to the clipboard"),
  );
}

export function BranchName({ name }: { name: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`Copy the branch name ${name}`}
            className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-control bg-muted px-1.5 py-0.5 font-mono text-caption text-foreground hover:bg-active focus-visible:outline-2 focus-visible:outline-ring"
            data-sound="off"
            onClick={() => copyText(name, `Copied ${name}`)}
          />
        }
      >
        <IconGitBranch aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate">{name}</span>
      </TooltipTrigger>
      <TooltipContent>Copy branch name</TooltipContent>
    </Tooltip>
  );
}

export function LineCounts({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="shrink-0 text-caption tabular-nums">
      <span className="text-diff-added-foreground">
        <span className="sr-only">{`${additions} added lines`}</span>
        <span aria-hidden="true">{`+${additions}`}</span>
      </span>{" "}
      <span className="text-diff-removed-foreground">
        <span className="sr-only">{`${deletions} removed lines`}</span>
        <span aria-hidden="true">{`−${deletions}`}</span>
      </span>
    </span>
  );
}
