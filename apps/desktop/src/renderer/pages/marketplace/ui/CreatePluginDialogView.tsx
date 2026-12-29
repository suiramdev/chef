import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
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
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@chef/ui/components/item";
import type { ReactNode } from "react";

export function CreatePluginDialogView({
  notice,
  onClose,
  children,
}: {
  notice?: ReactNode;
  onClose(): void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg" className="max-h-full overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create a plug-in</DialogTitle>
          <DialogDescription>
            An agent builds it for you. Pick an idea to start from: you can change the request
            before you send it, and only you turn the plug-in on.
          </DialogDescription>
        </DialogHeader>
        {notice}
        <ItemGroup aria-label="Ideas" className="grid grid-cols-1 sm:grid-cols-2">
          {children}
        </ItemGroup>
      </DialogContent>
    </Dialog>
  );
}

export function PluginIdeaView({
  icon,
  title,
  summary,
  disabled,
  onStart,
}: {
  icon: ReactNode;
  title: string;
  summary: string;
  disabled: boolean;
  onStart(): void;
}) {
  return (
    <div role="listitem" className="flex">
      <Item size="sm" render={<button type="button" disabled={disabled} onClick={onStart} />}>
        <ItemMedia variant="icon">{icon}</ItemMedia>
        <ItemContent>
          <ItemTitle>{title}</ItemTitle>
          <ItemDescription>{summary}</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  );
}

export function PluginToolsMissing() {
  return (
    <Alert role="status">
      <AlertTitle>This version of Chef can’t build plug-ins</AlertTitle>
      <AlertDescription>It came without the plug-in tools. Reinstall Chef.</AlertDescription>
    </Alert>
  );
}

export function PluginSkillOff({ skill, onTurnOn }: { skill: string; onTurnOn(): void }) {
  return (
    <Alert role="status">
      <AlertTitle>The {skill} skill is off</AlertTitle>
      <AlertDescription>Agents need it to build a plug-in.</AlertDescription>
      <AlertAction>
        <Button type="button" variant="outline" size="sm" onClick={onTurnOn}>
          Turn on
        </Button>
      </AlertAction>
    </Alert>
  );
}
