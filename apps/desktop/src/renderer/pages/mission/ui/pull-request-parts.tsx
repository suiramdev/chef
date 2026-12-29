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
import type { Button } from "@chef/ui/components/button";
import { useEffect, useId, useRef, useState, type ComponentProps } from "react";

import { desktop, userMessage } from "../../../shared/api";
import type { MissionPrompt } from "../model/use-mission-prompt";
import {
  CheckRowView,
  ChecksListView,
  ChecksSummaryView,
  CreatePullRequestView,
  QuickPromptButtonView,
  QuickPromptReasonView,
  WorkspaceStatusMessageView,
} from "./pull-request-parts-view";

type Provider = WorkspacePullRequest["provider"];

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

export function ChecksSummary({
  checks,
  loaded,
  provider,
}: {
  checks: ReadonlyArray<PullRequestCheck>;
  loaded: boolean;
  provider: Provider;
}) {
  return (
    <ChecksSummaryView
      loaded={loaded}
      request={forgeCopy(provider).request}
      state={checks.length === 0 ? undefined : overallCheck(checks)}
      summary={checksSummary(checks)}
    />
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
    <ChecksListView reference={changeRequestReference(provider, pullRequest.number)}>
      {pullRequest.checks.map((check, index) => (
        <CheckRowView
          key={`${index}:${check.name}`}
          name={check.name}
          state={check.state}
          url={check.url}
        />
      ))}
    </ChecksListView>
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
    return <WorkspaceStatusMessageView failed>{result.message}</WorkspaceStatusMessageView>;

  return (
    <WorkspaceStatusMessageView failed={false}>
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
    </WorkspaceStatusMessageView>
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
    <CreatePullRequestView
      request={request}
      cli={cli}
      head={`${head.repository}:${head.branch}`}
      base={`${base.repository}:${base.branch}`}
      defaultTitle={defaultTitle}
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
      <QuickPromptReasonView id={reasonId} failed={Boolean(error)}>
        {reason}
      </QuickPromptReasonView>
    ),
    button: (
      <QuickPromptButtonView
        label={label}
        variant={variant}
        disabled={prompt.unavailable !== undefined}
        describedBy={reason ? reasonId : undefined}
        onClick={() => {
          setError(undefined);
          prompt.send(message.text, message.mentions).then(
            () => onSent?.(),
            (failure) => {
              if (mounted.current) setError(userMessage(failure));
            },
          );
        }}
      />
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
