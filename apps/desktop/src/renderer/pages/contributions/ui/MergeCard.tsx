import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { resolveConflictsPrompt } from "@chef/client-runtime/forge-item-prompts";
import { mergeBlocker, mergeMethods, mergeWarnings } from "@chef/client-runtime/merge-copy";
import { approvalLine, checksLine, type MergeLine } from "@chef/client-runtime/merge-lines";
import type { PullRequestMergeMethod } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { useId, useState, type ReactNode } from "react";

import { userMessage } from "../../../shared/api";
import { CheckStateIcon } from "../../../shared/ui/check-state";
import { useStartMission } from "../model/use-start-mission";
import { useItem, type PullRequestDetail } from "./item-context";
import { ago, ItemStateIcon } from "./item-parts";

const mergeLabels: Record<PullRequestMergeMethod, string> = {
  squash: "Squash and merge",
  merge: "Merge",
  rebase: "Rebase and merge",
};

function Line({
  line: { state, title, note },
  children,
}: {
  line: MergeLine;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-start gap-2.5">
      <CheckStateIcon state={state} className="mt-0.5 size-4" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium wrap-break-word">{title}</span>
        {note && <span className="text-xs wrap-break-word text-muted-foreground">{note}</span>}
      </span>
      {children}
    </li>
  );
}

function MergeButton({
  pullRequest,
  startable,
}: {
  pullRequest: PullRequestDetail;
  startable: boolean;
}) {
  const { detail, act, announce } = useItem();
  const id = useId();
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

  const variant = awaited ? "outline" : "default";
  const disabled = blocker !== undefined || !method;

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
    <div className="flex flex-col gap-2">
      <ButtonGroup aria-label="Merge" className="w-full">
        <Button
          variant={variant}
          className="flex-1"
          disabled={disabled}
          aria-describedby={reason ? `${id}-reason` : undefined}
          onClick={() => setConfirming(true)}
        >
          <IconGitMerge aria-hidden="true" data-icon="inline-start" />
          {method ? mergeLabels[method] : "Merge"}
        </Button>
        {allowed.length > 1 && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant={variant}
                  size="icon"
                  aria-label="Choose how to merge"
                  disabled={disabled}
                />
              }
            >
              <IconDisclosure aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuRadioGroup
                value={method}
                onValueChange={(value) => setChosen(allowed.find((item) => item === value))}
              >
                {allowed.map((item) => (
                  <DropdownMenuRadioItem key={item} value={item} closeOnClick className="h-auto">
                    <span className="flex min-w-0 flex-col py-1.5 whitespace-normal">
                      <span>{mergeMethods[item].action}</span>
                      <span className="text-xs text-muted-foreground">
                        {mergeMethods[item].description(baseBranch)}
                      </span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </ButtonGroup>
      {reason && (
        <p id={`${id}-reason`} className="text-xs text-pretty text-muted-foreground">
          {reason}
        </p>
      )}
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (merging) return;
          setConfirming(open);
          setError(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {`Merge ${forgeItemReference(detail)} into ${baseBranch}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {[
                warning,
                method && mergeMethods[method].description(baseBranch),
                "Merging can't be undone from Chef.",
              ]
                .filter(Boolean)
                .join(" ")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={merging}>Cancel</AlertDialogCancel>
            <Button disabled={!method || merging} onClick={() => void merge()}>
              {merging && <Spinner data-icon="inline-start" aria-hidden />}
              {merging ? "Merging…" : method ? mergeMethods[method].action : "Merge"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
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

  return (
    <div className="flex flex-col gap-2">
      <Button disabled={busy} onClick={() => void markReady()}>
        {busy && <Spinner data-icon="inline-start" aria-hidden />}
        Ready for review
      </Button>
      <p
        role={error ? "alert" : undefined}
        className={`text-xs text-pretty ${error ? "text-destructive" : "text-muted-foreground"}`}
      >
        {error ?? "This is a draft. Mark it as ready before merging."}
      </p>
    </div>
  );
}

function Settled() {
  const { detail, now } = useItem();
  const { state, timeline, kind } = detail;
  const event = timeline.findLast((entry) => entry.type === "event" && entry.event === state);

  return (
    <section
      aria-label="Merge"
      className="flex min-w-0 items-start gap-2.5 rounded-xl border p-4 text-sm"
    >
      <ItemStateIcon item={{ kind, state, draft: false }} className="mt-0.5 size-4" />
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{state === "merged" ? "Merged" : "Closed"}</span>
        {event && (
          <span className="text-xs text-muted-foreground">
            {`${event.author ? `by ${event.author} ` : ""}${ago(event.createdAt, now)}`}
          </span>
        )}
      </span>
    </section>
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
    <section aria-label="Merge" className="flex min-w-0 flex-col gap-4 rounded-xl border p-4">
      <ul className="flex flex-col gap-3">
        {approval && <Line line={approval} />}
        {checks && (
          <Line line={checks}>
            {checks.state === "failure" && (
              <Button variant="outline" size="sm" onClick={() => openTab("checks")}>
                See why
              </Button>
            )}
          </Line>
        )}
        <Line
          line={
            conflicts
              ? { state: "failure", title: `Conflicts with ${baseBranch}` }
              : mergeable === "mergeable"
                ? { state: "success", title: `No conflicts with ${baseBranch}` }
                : { state: "pending", title: "Checking for conflicts" }
          }
        >
          {conflicts && start && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => start(resolveConflictsPrompt(detail, pullRequest))}
            >
              Resolve
            </Button>
          )}
        </Line>
        {!canWrite && (
          <Line
            line={{
              state: "pending",
              title: "Waiting for a maintainer",
              note: "You can comment and review, but not merge here.",
            }}
          />
        )}
      </ul>
      {pullRequest.state === "draft"
        ? (canWrite || canEdit) && <ReadyButton />
        : canWrite && <MergeButton pullRequest={pullRequest} startable={start !== null} />}
    </section>
  );
}
