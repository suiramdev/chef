import { Button } from "@chef/ui/components/button";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconPullRequestClosed } from "@pixilui/icons/react/pull-request-closed";
import type { ComponentProps, ReactNode } from "react";

import { CheckStateIcon, checkStateLabels } from "../../../shared/ui/check-state";
import { TitleDescriptionForm } from "../../../shared/ui/title-description-form";

export type PullRequestState = "open" | "draft" | "merged" | "closed";

type CheckState = keyof typeof checkStateLabels;

export const stateLabels: Record<PullRequestState, string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

export function PullRequestStateIcon({ state }: { state: PullRequestState }) {
  const Icon =
    state === "merged"
      ? IconGitMerge
      : state === "closed"
        ? IconPullRequestClosed
        : IconPullRequest;

  const color =
    state === "open"
      ? "text-diff-added-foreground"
      : state === "closed"
        ? "text-destructive"
        : "text-muted-foreground";

  return <Icon aria-hidden="true" className={`shrink-0 ${color}`} />;
}

export function ChecksSummaryView({
  loaded,
  request,
  state,
  summary,
}: {
  loaded: boolean;
  request: string;
  state: CheckState | undefined;
  summary: string;
}) {
  if (!loaded) return <span>{`Checks load when you refresh the ${request}.`}</span>;
  if (state === undefined) return <span>No checks reported</span>;

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <CheckStateIcon state={state} className="size-3.5" />
      <span className="truncate">{`Checks: ${summary}`}</span>
    </span>
  );
}

export function ChecksListView({
  reference,
  children,
}: {
  reference: string;
  children: ReactNode;
}) {
  return (
    <ul aria-label={`Checks for ${reference}`} className="divide-y rounded-lg border">
      {children}
    </ul>
  );
}

export function CheckRowView({
  name,
  state,
  url,
}: {
  name: string;
  state: CheckState;
  url: string | null;
}) {
  return (
    <li className="flex min-w-0 items-center gap-2.5 px-3 py-2 text-sm">
      <CheckStateIcon state={state} />
      <span className="min-w-0 flex-1 truncate">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {name}
          </a>
        ) : (
          name
        )}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">{checkStateLabels[state]}</span>
    </li>
  );
}

export function WorkspaceStatusMessageView({
  failed,
  children,
}: {
  failed: boolean;
  children: ReactNode;
}) {
  if (failed)
    return (
      <p role="alert" className="text-sm text-destructive">
        {children}
      </p>
    );

  return <p className="text-sm text-muted-foreground">{children}</p>;
}

export function CreatePullRequestView({
  request,
  cli,
  head,
  base,
  defaultTitle,
  onSubmit,
  onCancel,
}: {
  request: string;
  cli: string;
  head: string;
  base: string;
  defaultTitle: string;
  onSubmit(fields: { title: string; body: string }): Promise<void>;
  onCancel(): void;
}) {
  return (
    <TitleDescriptionForm
      label={`Create ${request}`}
      submitLabel={`Create ${request}`}
      busyLabel={`Creating ${request}…`}
      initialTitle={defaultTitle}
      note={`Creating publishes this branch's current commits to ${head} with your Git credentials, then opens a ${request} into ${base} with ${cli}.`}
      onCancel={onCancel}
      onSubmit={onSubmit}
    />
  );
}

export function QuickPromptReasonView({
  id,
  failed,
  children,
}: {
  id: string;
  failed: boolean;
  children: ReactNode;
}) {
  return (
    <span
      id={id}
      role={failed ? "alert" : undefined}
      className={failed ? "text-destructive" : undefined}
    >
      {children}
    </span>
  );
}

export function QuickPromptButtonView({
  label,
  variant,
  disabled,
  describedBy,
  onClick,
}: {
  label: string;
  variant?: ComponentProps<typeof Button>["variant"];
  disabled: boolean;
  describedBy: string | undefined;
  onClick(): void;
}) {
  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      disabled={disabled}
      aria-describedby={describedBy}
      onClick={onClick}
    >
      <IconAi data-icon="inline-start" aria-hidden="true" />
      {label}
    </Button>
  );
}
