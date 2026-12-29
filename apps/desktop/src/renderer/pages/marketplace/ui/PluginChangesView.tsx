import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@chef/ui/components/item";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import type { ReactNode } from "react";

import type { OverrideStatus } from "../../../shared/plugins";
import { CommandError } from "../../../shared/ui/command-error";

const statusLabels: Record<OverrideStatus, string> = {
  on: "On",
  missing: "Not in this Chef",
  changed: "Changed in Chef",
};

const statusHelp: Record<OverrideStatus, string | null> = {
  on: null,
  missing: "This version of Chef has nothing at this address, so the change is off.",
  changed:
    "Chef changed this part, or several parts share the address. Copy the address again with Inspect interface.",
};

export function PluginProblem({ children }: { children: string }) {
  return <span className="text-destructive">{children}</span>;
}

export function AddedPart({
  sharedWith,
  children,
}: {
  sharedWith: string | undefined;
  children: string;
}) {
  return (
    <li>
      <Item variant="outline" size="sm">
        <ItemContent className="min-w-0">
          <ItemTitle>{children}</ItemTitle>
          {sharedWith && <ItemDescription>Also replaced by {sharedWith}.</ItemDescription>}
        </ItemContent>
      </Item>
    </li>
  );
}

export function OverriddenPart({
  address,
  status,
  sharedWith,
}: {
  address: string;
  status: OverrideStatus;
  sharedWith: string | undefined;
}) {
  return (
    <li>
      <Item variant="outline" size="sm">
        <ItemContent className="min-w-0">
          <ItemTitle className="break-all">{address}</ItemTitle>
          {(statusHelp[status] || sharedWith) && (
            <ItemDescription>
              {statusHelp[status] ?? `Also changed by ${sharedWith}.`}
            </ItemDescription>
          )}
        </ItemContent>
        <ItemActions>
          <Badge variant={status === "on" ? "secondary" : "destructive"}>
            {statusLabels[status]}
          </Badge>
        </ItemActions>
      </Item>
    </li>
  );
}

export function PluginChangesView({
  name,
  changes,
  problem,
  onClose,
  children,
}: {
  name: string;
  changes: boolean;
  problem: string | undefined;
  onClose(): void;
  children?: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>What {name} changes</DialogTitle>
          <DialogDescription>
            {changes
              ? "What it adds to Chef, and the parts it replaces or overrides. Its code can also do more than this list shows."
              : "It changes no part of Chef right now."}
          </DialogDescription>
        </DialogHeader>
        {problem && <CommandError message={problem} />}
        <ul className="grid gap-2">{children}</ul>
      </DialogContent>
    </Dialog>
  );
}

export function SafeModeNoticeView({
  reason,
  daemonOff,
  onLeave,
}: {
  reason: "failed-start" | "requested";
  daemonOff: boolean;
  onLeave(): void;
}) {
  return (
    <Alert role="status">
      <IconGuardrail aria-hidden="true" />
      <AlertTitle>Chef is in safe mode</AlertTitle>
      <AlertDescription>
        {reason === "failed-start"
          ? "Chef didn’t finish starting with your plug-ins, so their interfaces are off. Turn off the one you suspect, then leave safe mode."
          : !daemonOff
            ? "Plug-ins are off in the interface. Another device turned them back on in Chef’s local service."
            : "Plug-ins are off, in the interface and in Chef’s local service. Pi extensions still load in conversations."}
        <div className="mt-2">
          <Button type="button" variant="outline" size="sm" onClick={onLeave}>
            Leave safe mode
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

export function DaemonSafeModeNoticeView({
  reason,
  plugin,
  starting,
  onStart,
}: {
  reason: "failed-start" | "requested";
  plugin: string | null;
  starting: boolean;
  onStart(): void;
}) {
  return (
    <Alert role="status">
      <IconGuardrail aria-hidden="true" />
      <AlertTitle>Plug-ins are off in Chef’s local service</AlertTitle>
      <AlertDescription>
        {reason === "requested"
          ? "Another device turned them off. Agents keep working without them."
          : `It didn’t finish starting twice in a row${plugin ? `, the last time while starting “${plugin}”` : ""}. Turn off the plug-in you suspect, then turn the others back on.`}
        <div className="mt-2">
          <Button type="button" variant="outline" size="sm" disabled={starting} onClick={onStart}>
            Turn plug-ins back on
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
