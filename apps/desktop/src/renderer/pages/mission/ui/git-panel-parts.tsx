import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import { creatableBranches, isOpen } from "@chef/client-runtime/work-done";
import type { WorkspaceBranch, WorkspaceGitAction, WorkspacePullRequest } from "@chef/domain";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { desktop, userMessage } from "../../../shared/api";
import type { FileChange } from "./ChangedFileRow";
import {
  BranchCardView,
  CommitBoxView,
  DiscardDialogView,
  FoundPullRequestView,
  LastCommitView,
  NoPullRequestView,
} from "./git-panel-parts-view";
import { ChecksSummary } from "./pull-request-parts";

type Kind = WorkspaceGitAction["kind"];

export function BranchCard({
  branch,
  pullRequest,
  pending,
  disabled,
  refresh,
  onAction,
  onShowPullRequest,
}: {
  branch: WorkspaceBranch;
  pullRequest: WorkspacePullRequest | undefined;
  pending: Kind | undefined;
  disabled: boolean;
  refresh: ReactNode;
  onAction(kind: "push" | "pull" | "fetch"): void;
  onShowPullRequest(): void;
}) {
  return (
    <BranchCardView
      name={branch.name}
      upstream={branch.upstream}
      publishable={branch.publishRemote !== null}
      ahead={branch.ahead}
      behind={branch.behind}
      lastCommit={<LastCommit branch={branch} />}
      pullRequest={<PullRequestRow entry={pullRequest} onShow={onShowPullRequest} />}
      pending={pending}
      disabled={disabled}
      refresh={refresh}
      onAction={onAction}
    />
  );
}

function PullRequestRow({
  entry,
  onShow,
}: {
  entry: WorkspacePullRequest | undefined;
  onShow(): void;
}) {
  if (!entry) return null;
  const { result, provider } = entry;
  const { request } = forgeCopy(provider);

  if (result.status === "found") {
    const { pullRequest } = result;

    return (
      <FoundPullRequestView
        request={request}
        reference={changeRequestReference(provider, pullRequest.number)}
        title={pullRequest.title}
        state={pullRequest.state}
        checks={
          isOpen(pullRequest) && (
            <ChecksSummary checks={pullRequest.checks} loaded provider={provider} />
          )
        }
        onShow={onShow}
      />
    );
  }

  if (!creatableBranches(entry)) return null;

  return <NoPullRequestView request={request} onShow={onShow} />;
}

export function CommitBox({
  missionId,
  repositoryId,
  staged,
  unstaged,
  branch,
  pending,
  disabled,
  onCommit,
}: {
  missionId: string;
  repositoryId: string;
  staged: number;
  unstaged: number;
  branch: WorkspaceBranch;
  pending: Kind | undefined;
  disabled: boolean;
  onCommit(action: { message: string; amend: boolean; push: boolean }): Promise<boolean>;
}) {
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState(false);
  const [writeError, setWriteError] = useState<string>();
  const request = useRef<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const alreadyPushed = Boolean(branch.upstream) && branch.ahead === 0;

  useEffect(
    () => () => {
      const active = request.current;

      request.current = null;

      if (active) void desktop.cancelCommitMessage(active).catch(() => undefined);
    },
    [],
  );

  async function commit(options: { amend: boolean; push: boolean }) {
    if (await onCommit({ message, ...options })) setMessage("");
  }

  async function generate() {
    if (request.current) return;
    const requestId = crypto.randomUUID();

    request.current = requestId;
    setWriting(true);
    setWriteError(undefined);

    try {
      const written = await desktop.generateCommitMessage({
        requestId,
        missionId,
        repositoryId,
        draft: message,
      });

      if (request.current !== requestId) return;
      setMessage(written);
      requestAnimationFrame(() => {
        const field = input.current;

        if (!field) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
      });
    } catch (cause) {
      if (request.current === requestId) setWriteError(userMessage(cause));
    } finally {
      if (request.current === requestId) {
        request.current = null;
        setWriting(false);
      }
    }
  }

  function stop() {
    const active = request.current;

    request.current = null;
    setWriting(false);

    if (active) void desktop.cancelCommitMessage(active).catch(() => undefined);
  }

  return (
    <CommitBoxView
      inputRef={input}
      message={message}
      staged={staged}
      unstaged={unstaged}
      canPush={Boolean(branch.name && (branch.upstream || branch.publishRemote))}
      canAmend={branch.lastCommit !== null && !alreadyPushed}
      committing={pending === "commit"}
      writing={writing}
      writeError={writeError}
      disabled={disabled}
      onMessageChange={setMessage}
      onCommit={(options) => void commit(options)}
      onGenerate={() => void generate()}
      onStop={stop}
    />
  );
}

function LastCommit({ branch }: { branch: WorkspaceBranch }) {
  if (!branch.lastCommit) return null;
  const pushed = Boolean(branch.upstream) && branch.ahead === 0;

  return (
    <LastCommitView
      hash={branch.lastCommit.hash}
      subject={branch.lastCommit.subject}
      message={branch.lastCommit.message}
      pushed={pushed}
    />
  );
}

export function DiscardDialog({
  files,
  onCancel,
  onConfirm,
}: {
  files: ReadonlyArray<FileChange> | undefined;
  onCancel(): void;
  onConfirm(): void;
}) {
  const only = files?.length === 1 ? files[0] : undefined;

  return (
    <DiscardDialogView
      open={files !== undefined}
      count={files?.length ?? 0}
      newFiles={files?.filter((file) => file.status === "untracked").length ?? 0}
      fileName={only?.path.slice(only.path.lastIndexOf("/") + 1)}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
