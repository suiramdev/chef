import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { formatCompactRelativeTime, formatFullDate } from "@chef/client-runtime/relative-time";
import type { ForgeItem } from "@chef/domain";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconMergeConflict } from "@pixilui/icons/react/merge-conflict";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { OwnerIcon } from "../../../features/select-owner";
import { CheckStateIcon } from "../../../shared/ui/check-state";
import { useItemMissions, workingLabel } from "../model/use-item-missions";
import { Ago, ForgeLogo, fullReference, ItemStateIcon, LabelBadge, stateLabel } from "./item-parts";

const shownLabels = 3;

const checks: Record<NonNullable<ForgeItem["checks"]>, { label: string; color: string }> = {
  pending: { label: "Running", color: "text-diff-modified-foreground" },
  success: { label: "Passed", color: "text-diff-added-foreground" },
  failure: { label: "Failed", color: "text-destructive" },
};

function Signal({ color = "", children }: { color?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap ${color}`}>{children}</span>
  );
}

function MissionSignal({ missionIds }: Pick<ForgeItem, "missionIds">) {
  const missions = useItemMissions()(missionIds).filter(
    ({ mission }) => mission.archivedAt === null,
  );

  const shown = missions.find((entry) => entry.working) ?? missions[0];

  if (!shown) return null;

  if (!shown.working)
    return (
      <Signal>
        <IconGitFork still aria-hidden="true" className="size-3.5" />
        <span className="sr-only">
          {missions.length === 1 ? "Has a mission" : `Has ${missions.length} missions`}
        </span>
      </Signal>
    );

  return (
    <Signal color="text-foreground">
      {shown.owner ? (
        <OwnerIcon owner={shown.owner} className="size-4" />
      ) : (
        <IconGitFork still aria-hidden="true" className="size-3.5" />
      )}
      {workingLabel(shown)}
    </Signal>
  );
}

function Signals({ item, now }: { item: ForgeItem; now: number }) {
  const check = item.checks && checks[item.checks];

  return (
    <span className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
      <MissionSignal missionIds={item.missionIds} />
      {item.review === "changes-requested" && (
        <Signal color="text-destructive">
          <IconWarning still aria-hidden="true" className="size-3.5" />
          Changes requested
        </Signal>
      )}
      {item.review === "approved" && (
        <Signal color="text-diff-added-foreground">
          <IconCheck still aria-hidden="true" className="size-3.5" />
          Approved
        </Signal>
      )}
      {item.checks && check && (
        <Signal color={check.color}>
          <CheckStateIcon still state={item.checks} className="size-3.5" />
          <span className="sr-only">Checks: </span>
          {check.label}
        </Signal>
      )}
      {item.conflicting && (
        <Signal color="text-destructive">
          <IconMergeConflict still aria-hidden="true" className="size-3.5" />
          Conflicts
        </Signal>
      )}
      {item.comments > 0 && (
        <Signal>
          <IconChat still aria-hidden="true" className="size-3.5" />
          {item.comments}
          <span className="sr-only">{item.comments === 1 ? " comment" : " comments"}</span>
        </Signal>
      )}
      <time
        dateTime={item.updatedAt}
        title={`Updated ${formatFullDate(item.updatedAt)}`}
        className="min-w-7 text-end"
      >
        <span className="sr-only">Updated </span>
        {formatCompactRelativeTime(item.updatedAt, now)}
      </time>
    </span>
  );
}

export function ItemRow({
  item,
  now,
  focusable,
  onOpen,
}: {
  item: ForgeItem;
  now: number;
  focusable: boolean;
  onOpen(): void;
}) {
  const id = forgeItemId(item);

  return (
    <li>
      <Link
        to="/contributions/$itemId"
        params={{ itemId: id }}
        data-item-row={id}
        tabIndex={focusable ? 0 : -1}
        onClick={onOpen}
        className="flex w-full flex-col gap-x-6 gap-y-1.5 rounded-lg px-3 py-2.5 outline-none focus-visible:outline-2 focus-visible:outline-ring @3xl:flex-row @3xl:items-center"
      >
        <span className="flex min-w-0 flex-1 items-start gap-3">
          <ItemStateIcon item={item} className="mt-0.5 size-4" />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 truncate text-sm font-medium">
                <span className="sr-only">{`${stateLabel(item)}: `}</span>
                {item.title}
              </span>
              {item.labels.slice(0, shownLabels).map((label) => (
                <LabelBadge key={label.name} label={label} />
              ))}
              {item.labels.length > shownLabels && (
                <span className="text-xs text-muted-foreground">
                  {`+${item.labels.length - shownLabels}`}
                  <span className="sr-only"> more labels</span>
                </span>
              )}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <ForgeLogo provider={item.provider} />
              <span className="min-w-0 truncate tabular-nums">{fullReference(item)}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">
                <Ago
                  timestamp={item.createdAt}
                  now={now}
                  verb={item.draft ? "draft opened" : "opened"}
                />
                {item.author && !item.relations.includes("authored") && ` by ${item.author}`}
              </span>
            </span>
          </span>
        </span>
        <span className="ps-7 @3xl:ps-0">
          <Signals item={item} now={now} />
        </span>
      </Link>
    </li>
  );
}
