import { IconMerged } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMerged";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import type { PullRequest, PullRequestMergeMethod, WorkspacePullRequest } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@chef/ui/components/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { changeRequestReference, forgeCopy, forgeKind } from "../../../shared/lib/forge-copy";
import { usePullRequestStore } from "../../../shared/model";
import { PullRequestForm } from "./pull-request-parts";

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
  const id = useId();
  const [base, setBase] = useState(pullRequest.baseBranch);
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

  const items = branches.status === "ready" ? branches.branches : [pullRequest.baseBranch];

  return (
    <PullRequestForm
      label={`Edit ${copy.request}`}
      submitLabel="Save changes"
      busyLabel="Saving…"
      initialTitle={pullRequest.title}
      initialBody={pullRequest.body}
      onCancel={onDone}
      fields={(busy) => (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-base`}>Base branch</Label>
          <Combobox
            items={items}
            value={base}
            disabled={busy || branches.status === "loading"}
            onValueChange={(value: string | null) => {
              if (value) setBase(value);
            }}
          >
            <ComboboxInput
              id={`${id}-base`}
              placeholder="Search branches"
              aria-describedby={`${id}-base-help`}
              disabled={busy || branches.status === "loading"}
            />
            <ComboboxContent>
              <ComboboxEmpty>No branches match.</ComboboxEmpty>
              <ComboboxList>
                {(branch: string) => (
                  <ComboboxItem key={branch} value={branch}>
                    {branch}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          <p
            id={`${id}-base-help`}
            role={branches.status === "error" ? "alert" : undefined}
            className={`text-xs ${branches.status === "error" ? "text-destructive" : "text-muted-foreground"}`}
          >
            {branches.status === "loading" ? (
              <ThinkingShimmer>{`Loading branches from ${copy.theName}…`}</ThinkingShimmer>
            ) : branches.status === "error" ? (
              `${branches.message} You can still save the title and description.`
            ) : (
              `Merges ${pullRequest.headBranch} into ${pullRequest.baseRepository ? `${pullRequest.baseRepository}:` : ""}${base}.`
            )}
          </p>
        </div>
      )}
      onSubmit={async ({ title, body }) => {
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
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        <IconPencil data-icon="inline-start" aria-hidden="true" />
        Edit
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{`Edit ${copy.request} ${changeRequestReference(props.provider, props.pullRequest.number)}`}</DialogTitle>
          <DialogDescription>
            {props.provider === "github" || props.provider === "gitlab"
              ? `Changes are saved to ${copy.name} with your ${copy.cli} sign-in.`
              : "Changes are saved to the forge with your CLI sign-in."}
          </DialogDescription>
        </DialogHeader>
        {open && <EditPullRequestForm {...props} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

const methods: Record<
  PullRequestMergeMethod,
  { action: string; description: (base: string) => string }
> = {
  squash: {
    action: "Squash and merge",
    description: (base) => `Combine every commit into one commit on ${base}.`,
  },
  merge: {
    action: "Create a merge commit",
    description: (base) => `Keep every commit and add a merge commit to ${base}.`,
  },
  rebase: {
    action: "Rebase and merge",
    description: (base) => `Replay each commit onto ${base} without a merge commit.`,
  },
};

function mergeBlocker(pullRequest: PullRequest, forge: string): string | undefined {
  if (pullRequest.state === "draft")
    return `Mark this draft ready for review on ${forge} before merging.`;

  if (pullRequest.mergeable === "conflicting" || pullRequest.mergeState === "dirty")
    return `Resolve the conflicts with ${pullRequest.baseBranch} before merging.`;

  return pullRequest.mergeMethods.length === 0
    ? `${pullRequest.baseRepository ?? "The base repository"} allows no merge method.`
    : undefined;
}

const mergeWarnings = (forge: string): Partial<Record<PullRequest["mergeState"], string>> => ({
  blocked: `${forge} reports missing required reviews or checks. It refuses the merge unless you can bypass branch protection.`,
  unstable: "Some checks aren't passing.",
  behind: "This branch is behind its base branch.",
});

export function MergePullRequest({
  missionId,
  repositoryId,
  pullRequest,
  provider,
  onMerged,
}: Target & { onMerged(): void }) {
  const copy = forgeCopy(provider);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<PullRequestMergeMethod | undefined>(
    pullRequest.mergeMethods[0],
  );

  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(true);
  const blocker = mergeBlocker(pullRequest, copy.theName);
  const warning = mergeWarnings(copy.TheName)[pullRequest.mergeState];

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
      onMerged();
    } catch (failure) {
      if (mounted.current) setError(userMessage(failure));
    } finally {
      if (mounted.current) setMerging(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p id={`${id}-reason`} className="min-w-0 flex-1 text-xs text-muted-foreground">
        {blocker ?? warning ?? `Ready to merge into ${pullRequest.baseBranch}.`}
      </p>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (merging) return;
          setOpen(next);
          setError(undefined);
        }}
      >
        <AlertDialogTrigger
          render={
            <Button
              type="button"
              size="sm"
              disabled={blocker !== undefined}
              aria-describedby={`${id}-reason`}
            />
          }
        >
          <IconMerged data-icon="inline-start" aria-hidden="true" />
          {mergeActions[forgeKind(provider)]}
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Merge ${changeRequestReference(provider, pullRequest.number)} into ${pullRequest.baseBranch}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {warning
                ? `${warning} Merging can't be undone from Chef.`
                : "Merging can't be undone from Chef."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p id={`${id}-method-label`} className="text-sm font-medium">
            Merge method
          </p>
          <RadioGroup
            aria-labelledby={`${id}-method-label`}
            value={method}
            disabled={merging}
            onValueChange={(value) => {
              const next = pullRequest.mergeMethods.find((item) => item === value);

              if (next) setMethod(next);
            }}
          >
            {pullRequest.mergeMethods.map((item) => (
              <div key={item} className="flex items-center gap-3 rounded-lg border p-3">
                <RadioGroupItem
                  id={`${id}-${item}`}
                  value={item}
                  aria-labelledby={`${id}-${item}-name`}
                  aria-describedby={`${id}-${item}-help`}
                />
                <Label htmlFor={`${id}-${item}`} className="flex-1">
                  <span>
                    <span id={`${id}-${item}-name`} className="block">
                      {methods[item].action}
                    </span>
                    <span
                      id={`${id}-${item}-help`}
                      className="mt-1 block text-xs font-normal text-muted-foreground"
                    >
                      {methods[item].description(pullRequest.baseBranch)}
                    </span>
                  </span>
                </Label>
              </div>
            ))}
          </RadioGroup>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={merging}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={!method || merging} onClick={() => void merge()}>
              {merging && <Spinner data-icon="inline-start" aria-hidden />}
              {merging ? "Merging…" : method ? methods[method].action : "Merge"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
