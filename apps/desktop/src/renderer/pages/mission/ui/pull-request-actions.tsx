import { changeRequestReference, forgeCopy, forgeKind } from "@chef/client-runtime/forge-copy";
import { mergeBlocker, mergeWarnings } from "@chef/client-runtime/merge-copy";
import type { PullRequest, PullRequestMergeMethod, WorkspacePullRequest } from "@chef/domain";
import { useEffect, useId, useRef, useState, type ReactElement } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { usePullRequestStore } from "../../../shared/model";
import {
  EditPullRequestDialogView,
  EditPullRequestFormView,
  MergePullRequestDialogView,
  MergePullRequestView,
  MergeTriggerView,
} from "./pull-request-actions-view";

type Target = {
  missionId: string;
  repositoryId: string;
  pullRequest: PullRequest;
  provider: WorkspacePullRequest["provider"];
};

const mergeActions = { github: "Merge pull request", gitlab: "Merge MR", unknown: "Merge" };

type Branches =
  | { status: "loading" }
  | { status: "ready"; branches: ReadonlyArray<string> }
  | { status: "error"; message: string };

function EditPullRequestForm({
  missionId,
  repositoryId,
  pullRequest,
  provider,
  onDone,
}: Target & { onDone(): void }) {
  const copy = forgeCopy(provider);
  const [branches, setBranches] = useState<Branches>({ status: "loading" });

  useEffect(() => {
    let current = true;

    void desktop
      .pullRequestBranches({
        type: "pull-request-branches",
        missionId,
        repositoryId,
        number: pullRequest.number,
      })
      .then(
        (names) => {
          if (current) setBranches({ status: "ready", branches: names });
        },
        (failure) => {
          if (current) setBranches({ status: "error", message: userMessage(failure) });
        },
      );

    return () => {
      current = false;
    };
  }, [missionId, repositoryId, pullRequest.number]);

  return (
    <EditPullRequestFormView
      request={copy.request}
      forge={copy.theName}
      initialTitle={pullRequest.title}
      initialBody={pullRequest.body}
      initialBase={pullRequest.baseBranch}
      headBranch={pullRequest.headBranch}
      baseRepository={pullRequest.baseRepository}
      branches={branches.status === "ready" ? branches.branches : [pullRequest.baseBranch]}
      loadingBranches={branches.status === "loading"}
      branchesError={branches.status === "error" ? branches.message : undefined}
      onCancel={onDone}
      onSubmit={async ({ title, body, base }) => {
        const updated = await desktop.updatePullRequest({
          type: "update-pull-request",
          missionId,
          repositoryId,
          number: pullRequest.number,
          title,
          body,
          base,
        });

        usePullRequestStore.getState().pullRequestUpdated(missionId, repositoryId, updated);
        onDone();
      }}
    />
  );
}

export function EditPullRequestDialog(props: Target) {
  const [open, setOpen] = useState(false);
  const copy = forgeCopy(props.provider);

  return (
    <EditPullRequestDialogView
      open={open}
      onOpenChange={setOpen}
      title={`Edit ${copy.request} ${changeRequestReference(props.provider, props.pullRequest.number)}`}
      description={
        props.provider === "github" || props.provider === "gitlab"
          ? `Changes are saved to ${copy.name} with your ${copy.cli} sign-in.`
          : "Changes are saved to the forge with your CLI sign-in."
      }
    >
      {open && <EditPullRequestForm {...props} onDone={() => setOpen(false)} />}
    </EditPullRequestDialogView>
  );
}

export function MergePullRequestDialog({
  missionId,
  repositoryId,
  pullRequest,
  provider,
  trigger,
  initialMethod,
  onMerged,
}: Target & {
  trigger: ReactElement;
  initialMethod?: PullRequestMergeMethod;
  onMerged?(): void;
}) {
  const copy = forgeCopy(provider);
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<PullRequestMergeMethod | undefined>(
    initialMethod ?? pullRequest.mergeMethods[0],
  );

  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function merge() {
    if (!method || merging) return;
    setMerging(true);
    setError(undefined);

    try {
      const merged = await desktop.mergePullRequest({
        type: "merge-pull-request",
        missionId,
        repositoryId,
        number: pullRequest.number,
        headCommit: pullRequest.headCommit,
        method,
      });

      usePullRequestStore.getState().pullRequestUpdated(missionId, repositoryId, merged);

      if (mounted.current) setOpen(false);
      onMerged?.();
    } catch (failure) {
      if (mounted.current) setError(userMessage(failure));
    } finally {
      if (mounted.current) setMerging(false);
    }
  }

  return (
    <MergePullRequestDialogView
      open={open}
      onOpenChange={(next) => {
        if (merging) return;
        setOpen(next);
        setError(undefined);
      }}
      trigger={trigger}
      reference={changeRequestReference(provider, pullRequest.number)}
      baseBranch={pullRequest.baseBranch}
      warning={mergeWarnings(copy.TheName)[pullRequest.mergeState]}
      methods={pullRequest.mergeMethods}
      method={method}
      merging={merging}
      error={error}
      onMethodChange={setMethod}
      onMerge={() => void merge()}
    />
  );
}

export function MergePullRequest({ onMerged, ...target }: Target & { onMerged(): void }) {
  const { pullRequest, provider } = target;
  const copy = forgeCopy(provider);
  const id = useId();
  const blocker = mergeBlocker(pullRequest, copy.theName);
  const warning = mergeWarnings(copy.TheName)[pullRequest.mergeState];

  return (
    <MergePullRequestView
      reasonId={`${id}-reason`}
      reason={blocker ?? warning ?? `Ready to merge into ${pullRequest.baseBranch}.`}
    >
      <MergePullRequestDialog
        {...target}
        onMerged={onMerged}
        trigger={
          <MergeTriggerView
            label={mergeActions[forgeKind(provider)]}
            blocked={blocker !== undefined}
            describedBy={`${id}-reason`}
          />
        }
      />
    </MergePullRequestView>
  );
}
