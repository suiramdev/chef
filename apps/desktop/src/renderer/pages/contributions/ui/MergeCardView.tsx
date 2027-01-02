import { mergeMethods } from "@chef/client-runtime/merge-copy";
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
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconGitMerge } from "@pixilui/icons/react/git-merge";
import { useId, type ReactNode } from "react";

import { CheckStateIcon, type checkStateLabels } from "../../../shared/ui/check-state";
import { ItemStateIcon } from "./item-parts";

const mergeLabels: Record<PullRequestMergeMethod, string> = {
  squash: "Squash and merge",
  merge: "Merge",
  rebase: "Rebase and merge",
};

export function MergeLineView({
  state,
  title,
  note,
  children,
}: {
  state: keyof typeof checkStateLabels;
  title: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-start gap-2.5">
      <CheckStateIcon state={state} className="mt-0.5 size-4" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body weight-semibold wrap-break-word">{title}</span>
        {note && <span className="text-caption wrap-break-word text-muted-foreground">{note}</span>}
      </span>
      {children}
    </li>
  );
}

export function MergeLineButtonView({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <Button variant="outline" size="sm" onClick={onClick}>
      {label}
    </Button>
  );
}

export function MergeButtonView({
  reference,
  baseBranch,
  methods,
  method,
  quiet = false,
  blocked = false,
  reason,
  warning,
  confirming,
  merging = false,
  error,
  onMethodChange,
  onConfirmingChange,
  onMerge,
}: {
  reference: string;
  baseBranch: string;
  methods: ReadonlyArray<PullRequestMergeMethod>;
  method: PullRequestMergeMethod | undefined;
  quiet?: boolean;
  blocked?: boolean;
  reason?: string;
  warning?: string;
  confirming: boolean;
  merging?: boolean;
  error?: string;
  onMethodChange(method: PullRequestMergeMethod | undefined): void;
  onConfirmingChange(confirming: boolean): void;
  onMerge(): void;
}) {
  const id = useId();
  const variant = quiet ? "outline" : "default";
  const disabled = blocked || !method;

  return (
    <div className="flex flex-col gap-2">
      <ButtonGroup aria-label="Merge" className="w-full">
        <Button
          variant={variant}
          className="flex-1"
          disabled={disabled}
          aria-describedby={reason ? `${id}-reason` : undefined}
          onClick={() => onConfirmingChange(true)}
        >
          <IconGitMerge aria-hidden="true" data-icon="inline-start" />
          {method ? mergeLabels[method] : "Merge"}
        </Button>
        {methods.length > 1 && (
          <DropdownMenu>
            <WithTooltip label="Choose how to merge">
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
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuRadioGroup
                value={method}
                onValueChange={(value) => onMethodChange(methods.find((item) => item === value))}
              >
                {methods.map((item) => (
                  <DropdownMenuRadioItem key={item} value={item} closeOnClick className="h-auto">
                    <span className="flex min-w-0 flex-col py-1.5 whitespace-normal">
                      <span>{mergeMethods[item].action}</span>
                      <span className="text-caption text-muted-foreground">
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
        <p id={`${id}-reason`} className="text-caption text-pretty text-muted-foreground">
          {reason}
        </p>
      )}
      <AlertDialog open={confirming} onOpenChange={onConfirmingChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Merge ${reference} into ${baseBranch}?`}</AlertDialogTitle>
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
            <p role="alert" className="text-body text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={merging}>Cancel</AlertDialogCancel>
            <Button disabled={!method} loading={merging} onClick={onMerge}>
              {method ? mergeMethods[method].action : "Merge"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function ReadyButtonView({
  busy = false,
  error,
  onClick,
}: {
  busy?: boolean;
  error?: string;
  onClick(): void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Button loading={busy} onClick={onClick}>
        Ready for review
      </Button>
      <p
        role={error ? "alert" : undefined}
        className={`text-caption text-pretty ${error ? "text-destructive" : "text-muted-foreground"}`}
      >
        {error ?? "This is a draft. Mark it as ready before merging."}
      </p>
    </div>
  );
}

export function SettledView({
  kind,
  state,
  note,
}: {
  kind: "pull-request" | "issue";
  state: "open" | "merged" | "closed";
  note?: string;
}) {
  return (
    <section
      aria-label="Merge"
      className="flex min-w-0 items-start gap-2.5 rounded-container border p-4 text-body"
    >
      <ItemStateIcon kind={kind} state={state} draft={false} className="mt-0.5 size-4" />
      <span className="flex min-w-0 flex-col">
        <span className="weight-semibold">{state === "merged" ? "Merged" : "Closed"}</span>
        {note !== undefined && <span className="text-caption text-muted-foreground">{note}</span>}
      </span>
    </section>
  );
}

export function MergeCardView({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <section
      aria-label="Merge"
      className="flex min-w-0 flex-col gap-4 rounded-container border p-4"
    >
      <ul className="flex flex-col gap-3">{children}</ul>
      {action}
    </section>
  );
}
