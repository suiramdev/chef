import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldLabel } from "@chef/ui/components/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconServer } from "@pixilui/icons/react/server";
import type { ComponentType, ReactNode } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export function CopyAgentItemView({
  Item,
  blocker,
  onCopy,
}: {
  Item: ComponentType<{ disabled?: boolean; onClick?(): void; children?: ReactNode }>;
  blocker?: string;
  onCopy(): void;
}) {
  return (
    <Item disabled={blocker !== undefined} onClick={onCopy}>
      <IconServer aria-hidden="true" />
      <span className="flex min-w-0 flex-col">
        <span>Copy to a server…</span>
        {blocker !== undefined && <span className="text-caption">{blocker}</span>}
      </span>
    </Item>
  );
}

export function CopyAgentDialogView({
  open,
  title,
  description,
  busy = false,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  busy?: boolean;
  children: ReactNode;
  onClose(): void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent size="lg" className="flex max-h-full flex-col" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function TargetOption({
  value,
  name,
  status,
  disabled = false,
}: {
  value: string;
  name: string;
  status: string;
  disabled?: boolean;
}) {
  return (
    <SelectItem value={value} disabled={disabled}>
      <span className="truncate">{name}</span>
      <span className="ml-auto pl-4 text-caption">{status}</span>
    </SelectItem>
  );
}

export function TargetFieldView({
  id,
  value,
  name,
  disabled = false,
  children,
  onValueChange,
}: {
  id: string;
  value: string;
  name: string;
  disabled?: boolean;
  children: ReactNode;
  onValueChange(serverId: string): void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Copy to</FieldLabel>
      <Select
        items={[{ value, label: name }]}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null && next !== value) onValueChange(next);
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </Field>
  );
}

export function CopyFormView({
  children,
  failure,
  busy,
  ready,
  onCancel,
  onCopy,
}: {
  children: ReactNode;
  failure?: string;
  busy: boolean;
  ready: boolean;
  onCancel(): void;
  onCopy(): void;
}) {
  return (
    <form
      noValidate
      aria-label="Copy agent"
      className="flex min-h-0 flex-1 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();

        if (ready && !busy) onCopy();
      }}
    >
      <div className="-mx-6 flex min-h-0 flex-1 flex-col gap-5 *:shrink-0 overflow-y-auto px-6 py-1">
        {children}
      </div>
      {failure && <CommandError message={failure} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !ready} loading={busy}>
          Copy agent
        </Button>
      </DialogFooter>
    </form>
  );
}

export function CopyContentsView({ memories, source }: { memories?: number; source: string }) {
  const memory =
    memories === undefined || memories === 0
      ? "no memory files"
      : memories === 1
        ? "1 memory file"
        : `${memories} memory files`;

  return (
    <dl className="grid gap-3 text-body">
      <div>
        <dt className="weight-semibold">Goes</dt>
        <dd className="text-muted-foreground">
          Name, title, description, picture, instructions with their learned rules,{" "}
          {memories === undefined ? "memory files" : memory}, effort and approvals.
        </dd>
      </div>
      <div>
        <dt className="weight-semibold">Stays on {source}</dt>
        <dd className="text-muted-foreground">
          Its chat, missions, model accounts, connector credentials and projects, and the skills it
          wrote for itself.
        </dd>
      </div>
    </dl>
  );
}

export function CheckingView({ server }: { server: string }) {
  return (
    <div role="status" className="text-body text-muted-foreground">
      <LoadingText>Checking what {server} has…</LoadingText>
    </div>
  );
}

export function CheckFailedView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn’t check the server</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <AlertAction>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}

export function LeftOutView({
  server,
  model,
  skills,
  connectors,
  memories,
}: {
  server: string;
  model?: string;
  skills?: string;
  connectors?: string;
  memories?: string;
}) {
  return (
    <>
      {(model || skills || connectors) && (
        <Alert>
          <AlertTitle>{server} doesn’t have everything</AlertTitle>
          <AlertDescription>
            <ul aria-label={`Missing on ${server}`} className="grid gap-1 wrap-anywhere">
              {model && <li>Model: {model}. The copy uses the default model.</li>}
              {skills && <li>Skills: {skills}</li>}
              {connectors && <li>Connectors: {connectors}</li>}
            </ul>
          </AlertDescription>
        </Alert>
      )}
      {memories && (
        <Alert>
          <AlertTitle>Some memory files stay behind</AlertTitle>
          <AlertDescription className="wrap-anywhere">{memories}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

export function CopiedView({
  name,
  opens,
  archived,
  archiving,
  failure,
  onOpen,
  onArchive,
  onDone,
}: {
  name: string;
  opens: boolean;
  archived: boolean;
  archiving: boolean;
  failure?: string;
  onOpen(): void;
  onArchive(): void;
  onDone(): void;
}) {
  return (
    <>
      {failure && <CommandError message={failure} />}
      <DialogFooter>
        <Button type="button" variant="ghost" className="sm:mr-auto" onClick={onDone}>
          Done
        </Button>
        {!archived && (
          <Button type="button" variant="outline" loading={archiving} onClick={onArchive}>
            Archive original
          </Button>
        )}
        <Button type="button" disabled={!opens} onClick={onOpen}>
          Open {name}
        </Button>
      </DialogFooter>
    </>
  );
}
