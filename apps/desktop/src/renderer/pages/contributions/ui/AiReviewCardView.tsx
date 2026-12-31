import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Speck } from "@chef/ui/components/speck";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconMore } from "@pixilui/icons/react/more";
import type { ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { PrivateNoteView } from "./FindingView";
import { Ago } from "./item-parts";

export function CommitView({ commit }: { commit: string }) {
  return (
    <code className="rounded-control bg-muted px-1.5 py-0.5 font-mono text-caption">
      {commit.slice(0, 7)}
    </code>
  );
}

export function AiReviewCardView({
  id,
  agent,
  agentIcon,
  verb,
  commit,
  timestamp,
  now,
  outdated = false,
  children,
  onAgain,
}: {
  id?: string;
  agent: string;
  agentIcon?: ReactNode;
  verb: string;
  commit?: string;
  timestamp?: string;
  now: number;
  outdated?: boolean;
  children: ReactNode;
  onAgain?(): void;
}) {
  return (
    <article
      id={id}
      tabIndex={-1}
      aria-label={`AI review by ${agent}`}
      className="min-w-0 scroll-mt-4 divide-y overflow-hidden rounded-container border outline-none focus-visible:outline-2 focus-visible:outline-ring"
    >
      <header className="flex min-h-11 min-w-0 items-center gap-2 px-4 py-2 text-caption text-muted-foreground">
        {agentIcon}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <span className="truncate weight-semibold text-foreground">{agent}</span>
          <span>{verb}</span>
          {commit && <CommitView commit={commit} />}
          {timestamp && <Ago timestamp={timestamp} now={now} />}
        </span>
        {outdated && (
          <Badge variant="solid" color="amber">
            Out of date
          </Badge>
        )}
        <PrivateNoteView />
        {onAgain && (
          <DropdownMenu>
            <WithTooltip label="More actions for this review">
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="More actions for this review"
                  />
                }
              >
                <IconMore aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={onAgain}>Review again…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      {children}
    </article>
  );
}

export function ReviewProgressView({
  activity,
  elapsed,
  stopping,
  onStop,
}: {
  activity: string;
  elapsed: ReactNode;
  stopping: boolean;
  onStop(): void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-4 py-3">
      <Speck state="busy" />
      <p className="min-w-0 flex-1 truncate font-mono text-caption">{activity}</p>
      <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{elapsed}</span>
      <Button variant="outline" size="sm" loading={stopping} onClick={onStop}>
        Stop
      </Button>
    </div>
  );
}

export function ReviewApprovalView({
  tool,
  detail,
  reason,
  busy,
  onAllow,
  onDeny,
}: {
  tool: string;
  detail: string;
  reason: string | null;
  busy: boolean;
  onAllow(): void;
  onDeny(): void;
}) {
  return (
    <div
      role="group"
      aria-label="Approval needed"
      className="flex min-w-0 flex-col gap-3 px-4 py-3"
    >
      <p className="text-body weight-semibold">{`It wants to use ${tool}`}</p>
      <pre className="max-h-40 overflow-auto rounded-control border px-3 py-2 font-mono text-caption whitespace-pre-wrap wrap-break-word">
        {detail}
      </pre>
      {reason && <p className="text-body text-muted-foreground">{reason}</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={onAllow}>
          Allow once
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={onDeny}>
          Deny
        </Button>
      </div>
    </div>
  );
}

export function ReviewNoticeView({
  problem = false,
  action,
  children,
  onAction,
}: {
  problem?: boolean;
  action?: string;
  children: string;
  onAction?(): void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-body">
      <p role={problem ? "alert" : undefined} className={problem ? "text-destructive" : ""}>
        {children}
      </p>
      {action && (
        <Button variant="outline" size="sm" onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

export function ReviewSummaryView({ text, readOnlyNote }: { text: string; readOnlyNote?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 px-4 py-3 text-body leading-relaxed">
      {readOnlyNote && <p className="text-muted-foreground">{readOnlyNote}</p>}
      <div className="max-w-2xl">
        <ResponseMarkdown text={text} />
      </div>
    </div>
  );
}

export function ReviewFindingsView({
  heading,
  selectable,
  selected,
  sendMenu,
  forgeName,
  children,
  onSelectAll,
  onClear,
  onFix,
  onPublish,
}: {
  heading: string;
  selectable: number;
  selected: number;
  sendMenu: ReactNode;
  forgeName: string;
  children: ReactNode;
  onSelectAll(): void;
  onClear(): void;
  onFix?(): void;
  onPublish?(): void;
}) {
  return (
    <section aria-label="AI review findings" className="min-w-0 divide-y">
      <div className="flex min-h-9 items-center justify-between gap-2 bg-muted px-4 py-1">
        <h3 className="text-caption weight-semibold tabular-nums">{heading}</h3>
        {selectable > 1 && (
          <Button variant="ghost" size="xs" onClick={selected > 0 ? onClear : onSelectAll}>
            {selected > 0 ? "Clear" : "Select all"}
          </Button>
        )}
      </div>
      <ul className="min-w-0 divide-y">{children}</ul>
      {selected > 0 && (
        <div
          role="group"
          aria-label="Act on the selected findings"
          className="sticky bottom-0 flex flex-wrap items-center gap-2 bg-muted px-4 py-2.5"
        >
          <span
            role="status"
            className="me-auto text-caption weight-semibold tabular-nums"
          >{`${selected} selected`}</span>
          {onFix && (
            <Button variant="outline" size="sm" onClick={onFix}>
              Fix in a mission
            </Button>
          )}
          {sendMenu}
          {onPublish && (
            <Button size="sm" onClick={onPublish}>
              {`Publish ${selected} on ${forgeName}…`}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
