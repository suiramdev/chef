import { botAvailableIn } from "@chef/domain";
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
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import { Link, useNavigate } from "@tanstack/react-router";

import { OwnerIcon } from "../../../features/select-owner";
import { useDesktopState } from "../../../shared/api";
import { startPrompt, type ItemPrompt } from "../lib/prompts";
import { useItemMissions } from "../model/use-item-missions";
import { useStartMission } from "../model/use-start-mission";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";

export function HandOff({ prompt }: { prompt: ItemPrompt }) {
  const { detail } = useItem();
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const agents =
    view.status === "ready"
      ? view.snapshot.bots.filter((bot) => botAvailableIn(bot, detail.projectId))
      : [];

  if (agents.length === 0)
    return <DropdownMenuItem disabled>No agent to hand off to</DropdownMenuItem>;

  function handOff(agentId: string) {
    const { text, mentions } = prompt;

    void navigate({
      to: "/agents/$agentId",
      params: { agentId },
      state: { agentPrompt: text, agentMentions: mentions },
    });
  }

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <IconHandoff aria-hidden="true" />
        Hand off
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        {agents.map((agent) => (
          <DropdownMenuItem key={agent.id} className="h-auto" onClick={() => handOff(agent.id)}>
            <OwnerIcon owner={agent} className="size-6" />
            <span className="flex min-w-0 flex-col py-1.5">
              <span className="truncate">{agent.name}</span>
              <span className="truncate text-xs text-muted-foreground">{agent.title}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <p className="mt-1 border-t px-2 pt-2 pb-1 text-xs text-pretty text-muted-foreground">
          {`Opens the agent’s chat with this ${itemNoun(detail)} tagged, ready to send.`}
        </p>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

export function StartMission() {
  const { detail } = useItem();
  const start = useStartMission(detail);
  const [latest] = useItemMissions()(
    detail.missions
      .toSorted((left, right) => right.startedAt.localeCompare(left.startedAt))
      .map(({ missionId }) => missionId),
  ).filter(({ mission }) => mission.archivedAt === null);

  const variant = detail.kind === "issue" ? "default" : "outline";

  if (!start && !latest) return null;

  const open = latest && (
    <Button
      variant={variant}
      render={<Link to="/missions/$missionId" params={{ missionId: latest.mission.id }} />}
    >
      Open mission
    </Button>
  );

  if (!start) return open;

  return (
    <ButtonGroup aria-label="Mission">
      {open ?? (
        <Button variant={variant} onClick={() => start(startPrompt(detail))}>
          Start mission
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant={variant} size="icon" aria-label="More ways to start work" />}
        >
          <IconDisclosure aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {latest && (
            <DropdownMenuItem onClick={() => start(startPrompt(detail))}>
              Start another mission
            </DropdownMenuItem>
          )}
          <HandOff prompt={startPrompt(detail)} />
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}
