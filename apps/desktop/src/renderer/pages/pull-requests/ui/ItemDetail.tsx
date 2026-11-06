import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconBranchSimple } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBranchSimple";
import { IconCrossSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossSmall";
import type { ForgeItem } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import type { Ref } from "react";

import { forgeCopy } from "../../../shared/lib/forge-copy";
import { formatCompactRelativeTime, formatFullDate } from "../../../shared/lib/relative-time";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { issuePrompt } from "../model/items";
import {
  checksLabel,
  ChecksIcon,
  ItemForgeBadge,
  itemReference,
  ItemStateIcon,
  LabelDot,
  reviewLabels,
  stateLabel,
} from "./item-parts";

function Ago({ timestamp, now, verb }: { timestamp: string; now: number; verb: string }) {
  const ago = formatCompactRelativeTime(timestamp, now);

  return (
    <time dateTime={timestamp} title={formatFullDate(timestamp)}>
      {`${verb} ${ago === "now" ? "just now" : `${ago} ago`}`}
    </time>
  );
}

export function ItemDetail({
  item,
  now,
  headingRef,
  onClose,
}: {
  item: ForgeItem;
  now: number;
  headingRef: Ref<HTMLHeadingElement>;
  onClose(): void;
}) {
  const reference = itemReference(item);

  return (
    <article aria-labelledby="forge-item-title" className="flex flex-col gap-5 px-6 pt-6 pb-10">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" className="-ms-2 lg:hidden" onClick={onClose}>
          <IconArrowLeft aria-hidden="true" data-icon="inline-start" />
          All items
        </Button>
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground max-lg:hidden">
          <ItemStateIcon item={item} className="size-3.5" />
          <ItemForgeBadge item={item} />
          <span className="truncate tabular-nums">{reference}</span>
        </p>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
          <IconCrossSmall aria-hidden="true" />
        </Button>
      </div>

      <header className="flex flex-col gap-2">
        <h2
          id="forge-item-title"
          ref={headingRef}
          tabIndex={-1}
          className="text-lg/snug font-semibold tracking-tight text-pretty outline-none"
        >
          {item.title}
        </h2>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{stateLabel(item)}</span>
          {item.review && (
            <>
              <span aria-hidden="true">·</span>
              <span className={item.review === "changes-requested" ? "text-destructive" : ""}>
                {reviewLabels[item.review]}
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="lg:hidden">{reference}</span>
          <span aria-hidden="true" className="lg:hidden">
            ·
          </span>
          {item.author && (
            <>
              <span>by {item.author}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <Ago timestamp={item.createdAt} now={now} verb="opened" />
          <span aria-hidden="true">·</span>
          <Ago timestamp={item.updatedAt} now={now} verb="updated" />
        </p>
      </header>

      {(item.branch || item.checks) && (
        <dl className="flex flex-col gap-2 rounded-xl bg-muted/60 p-3 text-xs">
          {item.branch && (
            <div className="flex items-center gap-2">
              <dt className="sr-only">Branch</dt>
              <IconBranchSimple
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <dd className="min-w-0 truncate font-mono">{item.branch}</dd>
            </div>
          )}
          {item.checks && (
            <div className="flex items-center gap-2">
              <dt className="sr-only">Checks</dt>
              <ChecksIcon state={item.checks} />
              <dd>{checksLabel(item.checks)}</dd>
            </div>
          )}
        </dl>
      )}

      {item.labels.length > 0 && (
        <ul aria-label="Labels" className="flex flex-wrap gap-1.5">
          {item.labels.map((label) => (
            <li key={label.name}>
              <Badge variant="outline">
                <LabelDot color={label.color} />
                {label.name}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {item.kind === "issue" && item.projectId && (
          <Button
            size="sm"
            render={
              <Link
                to="/"
                search={{ projectId: item.projectId }}
                state={() => ({ newMissionPrompt: issuePrompt(item) })}
              />
            }
          >
            Start a mission
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          render={<a href={item.url} target="_blank" rel="noopener noreferrer" />}
        >
          {`Open on ${forgeCopy(item.provider).name}`}
          <IconArrowUpRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      </div>

      <div className="border-t border-border/60 pt-5 text-sm leading-relaxed">
        {item.body.trim() ? (
          <ResponseMarkdown text={item.body} />
        ) : (
          <p className="text-muted-foreground">No description provided.</p>
        )}
      </div>
    </article>
  );
}
