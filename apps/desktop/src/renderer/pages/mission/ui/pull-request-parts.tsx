import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import { overallCheck } from "@chef/client-runtime/merge-lines";
import { conflictFixPrompt, type AgentMessage } from "@chef/client-runtime/work-done";
import type {
  GitHubBranch,
  PullRequest,
  PullRequestCheck,
  Repository,
  WorkspacePullRequest,
} from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconPullRequestClosed } from "@pixilui/icons/react/pull-request-closed";
import { useEffect, useId, useRef, useState, type ComponentProps } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { CheckStateIcon, checkStateLabels } from "../../../shared/ui/check-state";
import { TitleDescriptionForm } from "../../../shared/ui/title-description-form";
import type { MissionPrompt } from "../model/use-mission-prompt";

type Provider = WorkspacePullRequest["provider"];

export const stateLabels: Record<PullRequest["state"], string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed: "Closed",
};

export function checksSummary(checks: ReadonlyArray<PullRequestCheck>): string {
  if (checks.length === 0) return "No checks reported";
  const count = (state: PullRequestCheck["state"]) =>
    checks.filter((check) => check.state === state).length;

  return [
    count("failure") && `${count("failure")} failed`,
    count("pending") && `${count("pending")} pending`,
    count("success") && `${count("success")} passed`,
    count("skipped") && `${count("skipped")} skipped`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function PullRequestStateIcon({ pullRequest }: { pullRequest: PullRequest }) {
  const Icon =
    pullRequest.state === "merged"
      ? IconGitMerge
      : pullRequest.state === "closed"
        ? IconPullRequestClosed
        : IconPullRequest;

  const color =
    pullRequest.state === "open"
      ? "text-diff-added-foreground"
      : pullRequest.state === "closed"
        ? "text-destructive"
        : "text-muted-foreground";

  return <Icon aria-hidden="true" className={`shrink-0 ${color}`} />;
}

export function ChecksSummary({
  checks,
  loaded,
  provider,
}: {
  checks: ReadonlyArray<PullRequestCheck>;
  loaded: boolean;
  provider: Provider;
}) {
  if (!loaded)
    return <span>{`Checks load when you refresh the ${forgeCopy(provider).request}.`}</span>;

  if (checks.length === 0) return <span>No checks reported</span>;

  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <CheckStateIcon state={overallCheck(checks)} className="size-3.5" />
      <span className="truncate">{`Checks: ${checksSummary(checks)}`}</span>
    </span>
  );
}

export function ChecksList({
  pullRequest,
  provider,
}: {
  pullRequest: PullRequest;
  provider: Provider;
}) {
  return (
    <ul
      aria-label={`Checks for ${changeRequestReference(provider, pullRequest.number)}`}
      className="divide-y rounded-lg border"
    >
      {pullRequest.checks.map((check, index) => (
        <li
          key={`${index}:${check.name}`}
          className="flex min-w-0 items-center gap-2.5 px-3 py-2 text-sm"
        >
          <CheckStateIcon state={check.state} />
          <span className="min-w-0 flex-1 truncate">
            {check.url ? (
              <a
                href={check.url}
                target="_blank"
                rel="noreferrer"
                className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {check.name}
              </a>
            ) : (
              check.name
            )}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {checkStateLabels[check.state]}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function WorkspaceStatusMessage({
  result,
  provider,
}: {
  result: WorkspacePullRequest["result"];
  provider: Provider;
}) {
  if (result.status === "found") return null;
  const { name, request } = forgeCopy(provider);

  if (result.status === "unavailable")
    return (
      <p role="alert" className="text-sm text-destructive">
        {result.message}
      </p>
    );

  return (
    <p className="text-sm text-muted-foreground">
      {result.status === "none"
        ? !result.base
          ? `${result.head.repository} has no default branch to target, so a ${request} can't be created here.`
          : result.base.repository === result.head.repository &&
              result.base.branch === result.head.branch
            ? `This branch is published as ${result.head.repository}'s default branch ${result.base.branch}. Create a separate branch for this work, then create its ${request}.`
            : provider === "github" || provider === "gitlab"
              ? `No ${request} on ${name} yet.`
              : `No ${request} on this forge yet.`
        : result.status === "detached"
          ? `This checkout has no branch (detached HEAD), so no ${request} can match it.`
          : `This branch has no ${name} remote, so Chef can't look up its ${request}.`}
    </p>
  );
}

export function CreatePullRequest({
  missionId,
  repositoryId,
  branches,
  provider,
  defaultTitle,
  onCreated,
  onCancel,
}: {
  missionId: string;
  repositoryId: string;
  branches: { head: GitHubBranch; base: GitHubBranch };
  provider: Provider;
  defaultTitle: string;
  onCreated(pullRequest: PullRequest): void;
  onCancel(): void;
}) {
  const { head, base } = branches;
  const { request, cli } = forgeCopy(provider);

  return (
    <TitleDescriptionForm
      label={`Create ${request}`}
      submitLabel={`Create ${request}`}
      busyLabel={`Creating ${request}…`}
      initialTitle={defaultTitle}
      note={`Creating publishes this branch's current commits to ${head.repository}:${head.branch} with your Git credentials, then opens a ${request} into ${base.repository}:${base.branch} with ${cli}.`}
      onCancel={onCancel}
      onSubmit={async ({ title, body }) =>
        onCreated(
          await desktop.createPullRequest({
            type: "create-pull-request",
            missionId,
            repositoryId,
            title,
            body,
          }),
        )
      }
    />
  );
}

export function useQuickPrompt({
  label,
  message,
  prompt,
  variant,
  onSent,
}: {
  label: string;
  message: AgentMessage;
  prompt: MissionPrompt | undefined;
  variant?: ComponentProps<typeof Button>["variant"];
  onSent?: () => void;
}) {
  const reasonId = useId();
  const [error, setError] = useState<string>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  if (!prompt) return undefined;

  const reason = error ?? prompt.unavailable;

  return {
    reason: reason && (
      <span
        id={reasonId}
        role={error ? "alert" : undefined}
        className={error ? "text-destructive" : undefined}
      >
        {reason}
      </span>
    ),
    button: (
      <Button
        type="button"
        variant={variant}
        size="sm"
        disabled={prompt.unavailable !== undefined}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          setError(undefined);
          prompt.send(message.text, message.mentions).then(
            () => onSent?.(),
            (failure) => {
              if (mounted.current) setError(userMessage(failure));
            },
          );
        }}
      >
        <IconAi data-icon="inline-start" aria-hidden="true" />
        {label}
      </Button>
    ),
  };
}

export function useConflictFix(
  pullRequest: PullRequest,
  repository: Pick<Repository, "id" | "name">,
  prompt: MissionPrompt | undefined,
  {
    variant = "outline",
    onSent,
  }: Pick<Parameters<typeof useQuickPrompt>[0], "variant" | "onSent"> = {},
) {
  return useQuickPrompt({
    label: "Fix conflicts",
    message: conflictFixPrompt(pullRequest, repository),
    prompt,
    variant,
    onSent,
  });
}
