import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconBrain } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBrain";
import { IconCalendar1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCalendar1";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconLayoutRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLayoutRight";
import { IconSettingsSliderHor } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsSliderHor";
import { IconShieldCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShieldCheck";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { botAvatar, type Bot, type Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useId, useState } from "react";

import { effortLabels } from "../../../entities/agent-model";
import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useDesktopState } from "../../../shared/api";
import { usePageTab } from "../../../shared/model";
import { AgentAvatarBadge, type AgentMood } from "../../../shared/ui/agent-avatar";
import { DetailRow } from "../../../shared/ui/detail-row";
import { ActivityLinkContext } from "../../../widgets/chat-transcript";
import { AgentChat } from "./AgentChat";
import { addedText, availabilityText, useAgentModelName } from "./AgentDetails";
import { AgentSidebar, type AgentSidebarTab } from "./AgentSidebar";

function MissingAgent() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconAgent />
        </EmptyMedia>
        <EmptyTitle>
          <h1>Agent not found</h1>
        </EmptyTitle>
        <EmptyDescription>This agent was deleted or never existed.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/" />}>
          Go home
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function AgentTitle({
  agent,
  mood,
  projects,
  onDelete,
}: {
  agent: Bot;
  mood: AgentMood | undefined;
  projects: ReadonlyArray<Project>;
  onDelete(): void;
}) {
  const [open, setOpen] = useState(false);
  const model = useAgentModelName(agent);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <h1 className="flex min-w-0">
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-w-0 shrink"
              title={agent.name}
            />
          }
        >
          <AgentAvatarBadge avatar={botAvatar(agent)} mood={mood} className="size-5 shrink-0" />
          <span className="truncate font-medium text-foreground">{agent.name}</span>
        </PopoverTrigger>
      </h1>
      <PopoverContent align="start" className="w-84 max-w-(--available-width)">
        <div className="flex items-start gap-2">
          <PopoverTitle className="my-1 min-w-0 flex-1 wrap-anywhere">{agent.name}</PopoverTitle>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="ghost" size="icon-sm" aria-label="More actions" />
              }
            >
              <IconDotGrid1x3Horizontal aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                render={<Link to="/settings/agents/$agentId" params={{ agentId: agent.id }} />}
              >
                <IconSettingsSliderHor aria-hidden="true" />
                Edit agent
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  onDelete();
                }}
              >
                <IconTrashCan aria-hidden="true" />
                Delete agent
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {agent.description && <PopoverDescription>{agent.description}</PopoverDescription>}
        <dl>
          <DetailRow Icon={IconBrain} label="Model">
            <span className="truncate" title={model}>
              {model}
            </span>
            {agent.effort && <span className="shrink-0">· {effortLabels[agent.effort]}</span>}
          </DetailRow>
          <DetailRow Icon={IconShieldCheck} label="Approvals">
            {agent.approvalMode === "ask" ? "Asks first" : "Follows the mission"}
          </DetailRow>
          <DetailRow Icon={IconFolder1} label="Works in">
            <span className="truncate" title={availabilityText(agent, projects)}>
              {agent.availability.type === "everywhere"
                ? "Every project"
                : availabilityText(agent, projects)}
            </span>
          </DetailRow>
          <DetailRow Icon={IconCalendar1} label="Added">
            {addedText(agent)}
          </DetailRow>
        </dl>
      </PopoverContent>
    </Popover>
  );
}

export function AgentPage({ agentId }: { agentId: string }) {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const pageTab = usePageTab();
  const sidebarId = useId();
  const [tab, setTab] = useState<AgentSidebarTab>("missions");
  const [sidebar, setSidebar] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [mood, setMood] = useState<AgentMood>();
  const openMissions = useCallback(() => {
    setTab("missions");
    setSidebar(true);
  }, []);

  if (view.status !== "ready") return null;
  const agent = view.snapshot.bots.find((bot) => bot.id === agentId && bot.archivedAt === null);

  if (!agent) return <MissingAgent />;
  const projects = view.snapshot.projects.filter((project) => project.archivedAt === null);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-1 border-b px-2">
        <AgentTitle
          agent={agent}
          mood={mood}
          projects={projects}
          onDelete={() => setDeleting(true)}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label="Agent sidebar"
                aria-expanded={sidebar}
                aria-controls={sidebar ? sidebarId : undefined}
                onClick={() => setSidebar((open) => !open)}
              />
            }
          >
            <IconLayoutRight aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{sidebar ? "Hide sidebar" : "Show sidebar"}</TooltipContent>
        </Tooltip>
      </header>
      <div className="@container relative flex min-h-0 min-w-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <ActivityLinkContext value={openMissions}>
            <AgentChat key={agent.id} agent={agent} onMoodChange={setMood} />
          </ActivityLinkContext>
        </div>
        {sidebar && (
          <AgentSidebar
            id={sidebarId}
            agent={agent}
            mood={mood}
            projects={projects}
            tab={tab}
            onTabChange={setTab}
            onDelete={() => setDeleting(true)}
          />
        )}
      </div>
      <DeleteAgentDialog
        agent={agent}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() =>
          void navigate({
            to: "/",
            search: {},
            state: pageTab ? { replacesTab: pageTab } : undefined,
          })
        }
      />
    </div>
  );
}
