import type { AiFindingSeverity } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconDone } from "@pixilui/icons/react/done";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import { IconHide } from "@pixilui/icons/react/hide";
import { Link } from "@tanstack/react-router";
import type { ReactNode, Ref } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";

const severities = {
  blocker: { label: "Blocker", color: "red" },
  major: { label: "Major", color: "amber" },
  minor: { label: "Minor", color: "gray" },
} as const;

function SeverityBadge({ severity }: { severity: AiFindingSeverity }) {
  return (
    <Badge variant="solid" color={severities[severity].color}>
      {severities[severity].label}
    </Badge>
  );
}

export function PrivateNoteView() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-caption text-muted-foreground">
      <IconHide aria-hidden="true" className="size-3.5" />
      Only you see this
    </span>
  );
}

export function FindingStatusView({
  done = false,
  children,
}: {
  done?: boolean;
  children: string;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
      {done && (
        <IconDone aria-hidden="true" className="size-3.5 shrink-0 text-diff-added-foreground" />
      )}
      <span className="truncate">{children}</span>
    </span>
  );
}

function Detail({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h4 className="text-caption weight-semibold text-muted-foreground">{label}</h4>
      <ResponseMarkdown text={text} />
    </div>
  );
}

export function FindingDetailsView({
  problem,
  suggestion,
  rule,
  evidence,
  unverifiedReason,
  dismissedReason,
}: {
  problem: string;
  suggestion: string;
  rule?: string | null;
  evidence?: string;
  unverifiedReason?: string | null;
  dismissedReason?: string | null;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 text-body">
      {dismissedReason && <Detail label="Why you dismissed it" text={dismissedReason} />}
      <ResponseMarkdown text={problem} />
      <Detail label="Suggestion" text={suggestion} />
      {rule && <Detail label="Repository rule" text={rule} />}
      {evidence && (
        <div className="flex min-w-0 flex-col gap-1">
          <h4 className="text-caption weight-semibold text-muted-foreground">How it was checked</h4>
          <pre className="max-h-64 overflow-auto rounded-control border px-3 py-2 font-mono text-caption whitespace-pre-wrap wrap-break-word">
            {evidence}
          </pre>
        </div>
      )}
      {unverifiedReason && <Detail label="Why it wasn’t checked" text={unverifiedReason} />}
    </div>
  );
}

export function FindingRowView({
  severity,
  title,
  place,
  status,
  closed = false,
  open,
  selected,
  children,
  onOpenChange,
  onSelectedChange,
  onShowPlace,
}: {
  severity: AiFindingSeverity;
  title: string;
  place: string;
  status: ReactNode;
  closed?: boolean;
  open: boolean;
  selected?: boolean;
  children: ReactNode;
  onOpenChange(open: boolean): void;
  onSelectedChange?(selected: boolean): void;
  onShowPlace(): void;
}) {
  return (
    <li className="flex min-w-0 gap-2.5 px-4 py-3">
      <span className="flex h-6 w-4 shrink-0 items-center">
        {onSelectedChange && (
          <Checkbox
            checked={selected ?? false}
            aria-label={`Select ${title}`}
            onCheckedChange={onSelectedChange}
          />
        )}
      </span>
      <article
        aria-label={`${severities[severity].label}: ${title}`}
        className="flex min-w-0 flex-1 flex-col items-start gap-1"
      >
        <h3 className="w-full min-w-0">
          <button
            type="button"
            aria-expanded={open}
            className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-control text-start focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => onOpenChange(!open)}
          >
            <SeverityBadge severity={severity} />
            <span
              className={`min-w-0 flex-1 text-body weight-semibold wrap-break-word ${closed ? "text-muted-foreground" : ""}`}
            >
              {title}
            </span>
            <span className="flex h-6 max-w-1/2 min-w-0 shrink-0 items-center gap-2">
              {status}
              <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </span>
          </button>
        </h3>
        <button
          type="button"
          aria-label={`Show ${place} in Files`}
          className="max-w-full cursor-pointer truncate rounded-control font-mono text-caption text-muted-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={onShowPlace}
        >
          {place}
        </button>
        {open && <div className="flex w-full min-w-0 flex-col gap-3 pt-2">{children}</div>}
      </article>
    </li>
  );
}

export function LineFindingView({
  ref,
  agent,
  agentIcon,
  severity,
  title,
  status,
  children,
}: {
  ref?: Ref<HTMLElement>;
  agent: string;
  agentIcon?: ReactNode;
  severity: AiFindingSeverity;
  title: string;
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <article
      ref={ref}
      tabIndex={-1}
      aria-label={`${severities[severity].label}: ${title}`}
      className="flex min-w-0 scroll-my-16 flex-col gap-3 px-4 py-3 outline-none"
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-caption">
        <span className="flex min-w-0 items-center gap-1.5 weight-semibold">
          {agentIcon}
          <span className="truncate">{agent}</span>
        </span>
        <PrivateNoteView />
      </header>
      <div className="flex min-w-0 items-start gap-2">
        <SeverityBadge severity={severity} />
        <h3 className="min-w-0 flex-1 text-body weight-semibold wrap-break-word">{title}</h3>
        <span className="flex h-6 max-w-1/2 min-w-0 shrink-0 items-center">{status}</span>
      </div>
      {children}
    </article>
  );
}

export function SendToAgentView({
  what,
  disabled = false,
  children,
}: {
  what: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={disabled} />}>
        <IconHandoff aria-hidden="true" />
        Send to an agent
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {children}
        <p className="mt-1 border-t px-2 pt-2 pb-1 text-caption text-pretty text-muted-foreground">
          {`Opens the agent’s chat with ${what} tagged, ready to send.`}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FindingActionsView({
  title,
  missionId,
  sendMenu,
  forgeName,
  onFix,
  onComment,
  onDismiss,
}: {
  title: string;
  missionId?: string;
  sendMenu: ReactNode;
  forgeName: string;
  onFix?(): void;
  onComment?(): void;
  onDismiss?(): void;
}) {
  return (
    <div role="group" aria-label={`Act on ${title}`} className="flex flex-wrap items-center gap-2">
      {missionId !== undefined ? (
        <Button
          variant="outline"
          size="sm"
          render={<Link to="/missions/$missionId" params={{ missionId }} />}
        >
          Open mission
        </Button>
      ) : (
        onFix && (
          <Button variant="outline" size="sm" onClick={onFix}>
            Fix in a mission
          </Button>
        )
      )}
      {sendMenu}
      {onComment && (
        <Button variant="outline" size="sm" onClick={onComment}>
          {`Comment on ${forgeName}…`}
        </Button>
      )}
      {onDismiss && (
        <Button variant="ghost" size="sm" className="ms-auto" onClick={onDismiss}>
          Dismiss…
        </Button>
      )}
    </div>
  );
}
