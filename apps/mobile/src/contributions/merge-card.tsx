import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { resolveConflictsPrompt } from "@chef/client-runtime/forge-item-prompts";
import { mergeBlocker, mergeMethods, mergeWarnings } from "@chef/client-runtime/merge-copy";
import { approvalLine, checksLine, type MergeLine } from "@chef/client-runtime/merge-lines";
import type { ForgeItemDetail, PullRequestMergeMethod } from "@chef/domain";
import { useState } from "react";

import type { EnvironmentView } from "../model/environments";
import { allows } from "../model/use-environments";
import { Row } from "../ui/list";
import { toast } from "../ui/toast";
import { type ItemActions, projectOf, startMission } from "./forge";
import { MergeCardView, MergeLineView, MergeSheetView } from "./merge-card-view";

export function MergeCard({
  environment,
  detail,
  pullRequest,
  item,
  onChecks,
}: {
  readonly environment: EnvironmentView;
  readonly detail: ForgeItemDetail;
  readonly pullRequest: NonNullable<ForgeItemDetail["pullRequest"]>;
  readonly item: ItemActions;
  readonly onChecks: () => void;
}) {
  const [chosen, setChosen] = useState<PullRequestMergeMethod | null>(null);
  const [confirming, setConfirming] = useState(false);

  if (detail.state !== "open") return null;
  const copy = forgeCopy(detail.provider);
  const { mergeMethods: allowed, baseBranch, headBranch, headCommit, mergeState } = pullRequest;
  const method = allowed.find((entry) => entry === chosen) ?? allowed[0];
  const conflicts = pullRequest.mergeable === "conflicting" || mergeState === "dirty";
  const blocker = mergeBlocker(pullRequest, copy.theName);
  const warning = mergeWarnings(copy.TheName)[mergeState];
  const checks = checksLine(pullRequest.checks, pullRequest.pipeline !== null);
  const approval = approvalLine(pullRequest);
  const branch: MergeLine | undefined = conflicts
    ? { state: "failure", title: `Conflicts with ${baseBranch}` }
    : mergeState === "behind"
      ? { state: "pending", title: `Behind ${baseBranch}` }
      : pullRequest.mergeable === "mergeable"
        ? { state: "success", title: `No conflicts with ${baseBranch}` }
        : undefined;

  const git = allows(environment, "git") && detail.viewer.canWrite;
  const draft = pullRequest.state === "draft";
  const startable =
    conflicts && allows(environment, "operate") && projectOf(environment, detail) !== null;

  return (
    <MergeCardView
      action={git ? (draft ? "ready" : "merge") : undefined}
      busy={item.pending === "mark-ready"}
      disabled={item.busy || (!draft && (blocker !== undefined || !method))}
      note={git && !draft ? (blocker ?? warning) : undefined}
      onReady={() => void item.act({ type: "mark-ready" })}
      onMerge={() => setConfirming(true)}
      sheet={
        <MergeSheetView
          open={confirming}
          title={`Merge ${forgeItemReference(detail)} into ${baseBranch}?`}
          action={method ? mergeMethods[method].action : "Merge"}
          busy={item.pending === "merge"}
          disabled={!method}
          note={[warning, "Merging can’t be undone from Chef."].filter(Boolean).join(" ")}
          onClose={() => setConfirming(false)}
          onMerge={() => {
            if (!method) return;

            void item.act({ type: "merge", headCommit, method }).then((done) => {
              if (!done) return;
              setConfirming(false);
              toast(`${copy.Request} ${forgeItemReference(detail)} merged`, {
                icon: "git-merge",
              });
            });
          }}
        >
          {allowed.map((entry) => (
            <Row
              key={entry}
              title={mergeMethods[entry].action}
              detail={mergeMethods[entry].description(baseBranch)}
              trail={entry === method ? "check" : undefined}
              onPress={() => setChosen(entry)}
            />
          ))}
        </MergeSheetView>
      }
    >
      {[checks, approval, branch].map((line) =>
        line ? (
          <MergeLineView
            key={line.title}
            state={line.state}
            title={line.title}
            note={line.note}
            onSee={line === checks && line.state === "failure" ? onChecks : undefined}
            onResolve={
              line === branch && startable
                ? () =>
                    startMission(
                      environment,
                      detail,
                      resolveConflictsPrompt(detail, { baseBranch, headBranch }),
                    )
                : undefined
            }
          />
        ) : null,
      )}
    </MergeCardView>
  );
}
