import { AlertDialogTrigger } from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import { ComposerToast } from "@chef/ui/components/composer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import type { ReactNode } from "react";

import { PullRequestStateIcon, type PullRequestState } from "./pull-request-parts-view";

export function CreatePullRequestDialogView({
  open,
  onOpenChange,
  request,
  trigger,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  request: string;
  trigger?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{`Open a ${request}`}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function OpenTriggerView({ request }: { request: string }) {
  return (
    <DialogTrigger render={<Button type="button" size="sm" />}>{`Open a ${request}`}</DialogTrigger>
  );
}

export function CreateManuallyTriggerView({ request }: { request: string }) {
  return (
    <DialogTrigger
      render={
        <Button
          type="button"
          size="icon-sm"
          aria-label={`Create the ${request} manually`}
          title={`Create the ${request} manually`}
        />
      }
    >
      <IconDisclosure aria-hidden="true" />
    </DialogTrigger>
  );
}

export function SquashTriggerView() {
  return (
    <AlertDialogTrigger render={<Button type="button" size="sm" />}>
      Squash & merge
    </AlertDialogTrigger>
  );
}

export function OpenPullRequestToastView({
  title,
  request,
  quickAction,
  reason,
  children,
  onDismiss,
}: {
  title: string;
  request: string;
  quickAction?: ReactNode;
  reason?: ReactNode;
  children: ReactNode;
  onDismiss(): void;
}) {
  return (
    <ComposerToast
      icon={<IconPullRequest />}
      title={title}
      onDismiss={onDismiss}
      action={
        quickAction ? (
          <ButtonGroup aria-label={`Open a ${request}`}>
            {quickAction}
            {children}
          </ButtonGroup>
        ) : (
          children
        )
      }
    >
      {reason && <p className="pl-6 text-xs text-muted-foreground">{reason}</p>}
    </ComposerToast>
  );
}

export function FixConflictsToastView({
  title,
  reference,
  state,
  baseBranch,
  action,
  reason,
  onDismiss,
}: {
  title: string;
  reference: string;
  state: PullRequestState;
  baseBranch: string;
  action?: ReactNode;
  reason?: ReactNode;
  onDismiss(): void;
}) {
  return (
    <ComposerToast
      icon={<PullRequestStateIcon state={state} />}
      title={`${title}. ${reference} conflicts with ${baseBranch}.`}
      action={action}
      onDismiss={onDismiss}
    >
      {reason && <p className="pl-6 text-xs text-muted-foreground">{reason}</p>}
    </ComposerToast>
  );
}

export function MarkReadyToastView({
  title,
  reference,
  state,
  busy = false,
  error,
  onMarkReady,
  onDismiss,
}: {
  title: string;
  reference: string;
  state: PullRequestState;
  busy?: boolean;
  error?: string;
  onMarkReady(): void;
  onDismiss(): void;
}) {
  return (
    <ComposerToast
      icon={<PullRequestStateIcon state={state} />}
      title={`${title}. ${reference} is a draft.`}
      onDismiss={onDismiss}
      action={
        <Button type="button" size="sm" disabled={busy} onClick={onMarkReady}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          Mark as ready
        </Button>
      }
    >
      {error && (
        <p role="alert" className="pl-6 text-xs text-destructive">
          {error}
        </p>
      )}
    </ComposerToast>
  );
}

export function SquashToastView({
  title,
  reference,
  state,
  action,
  onDismiss,
}: {
  title: string;
  reference: string;
  state: PullRequestState;
  action: ReactNode;
  onDismiss(): void;
}) {
  return (
    <ComposerToast
      icon={<PullRequestStateIcon state={state} />}
      title={`${title}. ${reference} is open.`}
      onDismiss={onDismiss}
      action={action}
    />
  );
}
