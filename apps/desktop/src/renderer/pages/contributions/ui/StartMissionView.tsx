import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function NoAgentView() {
  return <DropdownMenuItem disabled>No agent to hand off to</DropdownMenuItem>;
}

export function AgentOptionView({
  name,
  title,
  icon,
  onSelect,
}: {
  name: string;
  title: string;
  icon: ReactNode;
  onSelect(): void;
}) {
  return (
    <DropdownMenuItem className="h-auto" onClick={onSelect}>
      {icon}
      <span className="flex min-w-0 flex-col py-1.5">
        <span className="truncate">{name}</span>
        <span className="truncate text-caption text-muted-foreground">{title}</span>
      </span>
    </DropdownMenuItem>
  );
}

export function HandOffView({ noun, children }: { noun: string; children: ReactNode }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <IconHandoff aria-hidden="true" />
        Hand off
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        {children}
        <p className="mt-1 border-t px-2 pt-2 pb-1 text-caption text-pretty text-muted-foreground">
          {`Opens the agent’s chat with this ${noun} tagged, ready to send.`}
        </p>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export function StartMissionView({
  primary,
  missionId,
  handOff,
  onStart,
}: {
  primary: boolean;
  missionId?: string;
  handOff: ReactNode;
  onStart: (() => void) | undefined;
}) {
  const variant = primary ? "default" : "outline";

  const open = missionId !== undefined && (
    <Button variant={variant} render={<Link to="/missions/$missionId" params={{ missionId }} />}>
      Open mission
    </Button>
  );

  if (!onStart) return open;

  return (
    <ButtonGroup aria-label="Mission">
      {open || (
        <Button variant={variant} onClick={onStart}>
          Start mission
        </Button>
      )}
      <DropdownMenu>
        <WithTooltip label="More ways to start work">
          <DropdownMenuTrigger
            render={<Button variant={variant} size="icon" aria-label="More ways to start work" />}
          >
            <IconDisclosure aria-hidden="true" />
          </DropdownMenuTrigger>
        </WithTooltip>
        <DropdownMenuContent align="end" className="w-48">
          {missionId !== undefined && (
            <DropdownMenuItem onClick={onStart}>Start another mission</DropdownMenuItem>
          )}
          {handOff}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}
