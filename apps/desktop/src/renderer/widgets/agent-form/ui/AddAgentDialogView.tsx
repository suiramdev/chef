import type { AgentAvatarId } from "@chef/domain";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { FieldGroup } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useId, type FormEvent, type ReactNode } from "react";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { CommandError } from "../../../shared/ui/command-error";
import { SettingsRow } from "../../../shared/ui/settings-card";
import { lastStep, stepFocus, stepPanelId, steps } from "../model/steps";
import { SkillsError } from "./CheckListView";

export function AddAgentDialogView({
  open,
  step,
  busy,
  customized,
  failure,
  discarding,
  onLeave,
  onBack,
  onCreate,
  onSubmit,
  onDiscardingChange,
  onDiscard,
  children,
}: {
  open: boolean;
  step: number;
  busy: boolean;
  customized: boolean;
  failure?: string;
  discarding: boolean;
  onLeave(): void;
  onBack(): void;
  onCreate(): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  onDiscardingChange(discarding: boolean): void;
  onDiscard(): void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onLeave()}>
      <DialogContent
        size="lg"
        className="flex h-152 max-h-full flex-col"
        showCloseButton={!busy}
        initialFocus={() => document.getElementById(stepFocus[0])}
      >
        <form
          noValidate
          aria-label="Add agent"
          className="flex min-h-0 flex-1 flex-col gap-4"
          onSubmit={onSubmit}
        >
          <DialogHeader>
            <DialogTitle>Add agent</DialogTitle>
          </DialogHeader>
          <StepProgressView current={step} />
          <div
            key={step}
            id={stepPanelId(step)}
            role="group"
            aria-label={`${steps[step]}, step ${step + 1} of ${steps.length}`}
            tabIndex={-1}
            className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-1 outline-none"
          >
            {children}
          </div>
          {failure && <CommandError message={failure} />}
          <DialogFooter>
            {step === 0 ? (
              <Button type="button" variant="outline" onClick={onLeave}>
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="sm:mr-auto"
                disabled={busy}
                onClick={onBack}
              >
                Back
              </Button>
            )}
            {step === 1 && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                aria-busy={busy || undefined}
                onClick={onCreate}
              >
                {busy && <Spinner data-icon="inline-start" aria-hidden />}
                {busy ? "Adding…" : customized ? "Add agent" : "Use defaults and add"}
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy}
              aria-busy={(busy && step === lastStep) || undefined}
              onClick={(event) => {
                if (event.detail > 1) event.preventDefault();
              }}
            >
              {busy && step === lastStep && <Spinner data-icon="inline-start" aria-hidden />}
              {step < lastStep ? "Next" : busy ? "Adding…" : "Add agent"}
            </Button>
          </DialogFooter>
        </form>
        <AlertDialog open={discarding} onOpenChange={onDiscardingChange}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard this agent?</AlertDialogTitle>
              <AlertDialogDescription>What you filled in will be lost.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep editing</AlertDialogCancel>
              <Button type="button" variant="destructive" onClick={onDiscard}>
                Discard
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

export function StepProgressView({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="grid grid-cols-3 gap-2">
      {steps.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? "step" : undefined}
          className="space-y-2 text-xs text-muted-foreground aria-[current=step]:font-medium aria-[current=step]:text-foreground"
        >
          <span
            aria-hidden="true"
            className={`block h-0.5 rounded-full transition-colors duration-150 motion-reduce:transition-none ${index <= current ? "bg-primary" : "bg-border"}`}
          />
          <span className="block">{label}</span>
        </li>
      ))}
    </ol>
  );
}

export function IdentityStepView({
  avatar,
  randomize,
  options,
  children,
}: {
  avatar: AgentAvatarId;
  randomize: ReactNode;
  options: ReactNode;
  children: ReactNode;
}) {
  const labelId = useId();

  return (
    <>
      <div className="flex items-start gap-4">
        <AgentAvatarBadge avatar={avatar} mood="idle" large className="size-18 shrink-0" />
        <FieldGroup>{children}</FieldGroup>
      </div>
      <div role="group" aria-labelledby={labelId} className="space-y-2">
        <div className="flex items-center justify-between gap-4">
          <span id={labelId} className="text-sm font-medium">
            Avatar
          </span>
          {randomize}
        </div>
        {options}
      </div>
    </>
  );
}

export function AlwaysAskRowView({
  id,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange(checked: boolean): void;
}) {
  return (
    <SettingsRow
      title={<label htmlFor={id}>Always ask before acting</label>}
      description={<span id={`${id}-hint`}>Even when the mission approves automatically.</span>}
    >
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        onCheckedChange={(next) => onCheckedChange(next)}
      />
    </SettingsRow>
  );
}

export function EmptyChoicesView({ children }: { children: ReactNode }) {
  return <p className="border-t px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

export function LoadingSkillsView() {
  return (
    <div aria-busy="true" aria-label="Loading skills" className="border-t p-4">
      <Skeleton className="h-4 w-40" />
    </div>
  );
}

export function FailedSkillsView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <div className="border-t p-3">
      <SkillsError message={message} onRetry={onRetry} />
    </div>
  );
}
