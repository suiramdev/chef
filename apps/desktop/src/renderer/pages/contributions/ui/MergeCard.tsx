import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { resolveConflictsPrompt } from "@chef/client-runtime/forge-item-prompts";
import { mergeBlocker, mergeWarnings } from "@chef/client-runtime/merge-copy";
import { approvalLine, checksLine } from "@chef/client-runtime/merge-lines";
import type { PullRequestMergeMethod } from "@chef/domain";
import { useState } from "react";

import { userMessage } from "../../../shared/api";
import { useStartMission } from "../model/use-start-mission";
import { useItem, type PullRequestDetail } from "./item-context";
import { ago } from "./item-parts";
import {
  MergeButtonView,
  MergeCardView,
  MergeLineButtonView,
  MergeLineView,
  ReadyButtonView,
  SettledView,
} from "./MergeCardView";

function MergeButton({
  pullRequest,
  startable,
}: {
  pullRequest: PullRequestDetail;
  startable: boolean;
}) {
  const { detail, act, announce } = useItem();
  const copy = forgeCopy(detail.provider);
  const [chosen, setChosen] = useState<PullRequestMergeMethod>();
  const [confirming, setConfirming] = useState(false);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string>();
  const { mergeMethods: allowed, baseBranch, headCommit, mergeState } = pullRequest;
  const method = allowed.find((item) => item === chosen) ?? allowed[0];
  const blocker = mergeBlocker(pullRequest, copy.theName);
  const warning = mergeWarnings(copy.TheName)[mergeState];
  const conflicts = pullRequest.mergeable === "conflicting" || mergeState === "dirty";
  const reason = blocker
    ? `${blocker}${conflicts && startable ? " Resolve opens a new mission on this branch." : ""}`
    : warning;

  const awaited = pullRequest.reviewers.some(
    (reviewer) => reviewer.name === detail.viewer.name && reviewer.state === "waiting",
  );

  async function merge() {
    if (!method || merging) return;
    setMerging(true);
    setError(undefined);

    try {
      await act({ type: "merge", headCommit, method });
      announce(`${copy.Request} ${forgeItemReference(detail)} merged.`);
      setConfirming(false);
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setMerging(false);
    }
  }

  return (
    <MergeButtonView
      reference={forgeItemReference(detail)}
      baseBranch={baseBranch}
      methods={allowed}
      method={method}
      quiet={awaited}
      blocked={blocker !== undefined}
      reason={reason}
      warning={warning}
      confirming={confirming}
      merging={merging}
      error={error}
      onMethodChange={setChosen}
      onConfirmingChange={(open) => {
        if (merging) return;
        setConfirming(open);
        setError(undefined);
      }}
      onMerge={() => void merge()}
    />
  );
}

function ReadyButton() {
  const { act, announce } = useItem();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function markReady() {
    setBusy(true);
    setError(undefined);

    try {
      await act({ type: "mark-ready" });
      announce("Ready for review.");
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return <ReadyButtonView busy={busy} error={error} onClick={() => void markReady()} />;
}

function Settled() {
  const { detail, now } = useItem();
  const { state, timeline, kind } = detail;
  const event = timeline.findLast((entry) => entry.type === "event" && entry.event === state);

  return (
    <SettledView
      kind={kind}
      state={state}
      note={event && `${event.author ? `by ${event.author} ` : ""}${ago(event.createdAt, now)}`}
    />
  );
}

export function MergeCard({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { detail, openTab } = useItem();
  const start = useStartMission(detail);

  if (detail.state !== "open") return <Settled />;
  const { baseBranch, mergeable, mergeState } = pullRequest;
  const { canWrite, canEdit } = detail.viewer;
  const conflicts = mergeable === "conflicting" || mergeState === "dirty";
  const approval = approvalLine(pullRequest);
  const checks = checksLine(pullRequest.checks, pullRequest.pipeline !== null);

  return (
    <MergeCardView
      action={
        pullRequest.state === "draft"
          ? (canWrite || canEdit) && <ReadyButton />
          : canWrite && <MergeButton pullRequest={pullRequest} startable={start !== null} />
      }
    >
      {approval && (
        <MergeLineView state={approval.state} title={approval.title} note={approval.note} />
      )}
      {checks && (
        <MergeLineView state={checks.state} title={checks.title} note={checks.note}>
          {checks.state === "failure" && (
            <MergeLineButtonView label="See why" onClick={() => openTab("checks")} />
          )}
        </MergeLineView>
      )}
      <MergeLineView
        state={conflicts ? "failure" : mergeable === "mergeable" ? "success" : "pending"}
        title={
          conflicts
            ? `Conflicts with ${baseBranch}`
            : mergeable === "mergeable"
              ? `No conflicts with ${baseBranch}`
              : "Checking for conflicts"
        }
      >
        {conflicts && start && (
          <MergeLineButtonView
            label="Resolve"
            onClick={() => start(resolveConflictsPrompt(detail, pullRequest))}
          />
        )}
      </MergeLineView>
      {!canWrite && (
        <MergeLineView
          state="pending"
          title="Waiting for a maintainer"
          note="You can comment and review, but not merge here."
        />
      )}
    </MergeCardView>
  );
}
