import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent";
import { IconSettingsSliderHor } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsSliderHor";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { botAvatar, type Bot, type Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";

import { effortLabels } from "../../../entities/agent-model";
import { DeleteAgentDialog } from "../../../features/manage-agent";
import { useAccountModels } from "../../../features/select-model";
import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore, usePageTab, useWallpaper } from "../../../shared/model";
import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";
import { ActivityOverview } from "../../../widgets/activity-overview";
import { DitherHero } from "../../../widgets/dither-hero";
import { NewMissionComposer } from "../../../widgets/new-mission";

const instructionsPreviewLength = 480;

const addedOn = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

function availabilityText(agent: Bot, projects: ReadonlyArray<Project>) {
  const { availability } = agent;

  if (availability.type === "everywhere") return "Every Project, and missions outside Projects";
  if (availability.type === "outside-projects") return "Only missions outside Projects";

  const names = projects
    .filter((project) => availability.projectIds.includes(project.id))
    .map((project) => project.name);

  return names.length > 0 ? names.join(", ") : "No Project yet";
}

function skillsText(agent: Bot) {
  const { skills } = agent;

  if (skills.type === "all") return "All installed skills";
  if (skills.type === "none" || skills.names.length === 0) return "No skills";

  return skills.names.join(", ");
}

function ModelFact({ agent }: { agent: Bot }) {
  const { view } = useDesktopState();
  const accountId =
    view.status === "ready"
      ? (view.snapshot.agentAccounts.find((account) => account.harnessId === "pi")?.id ?? null)
      : null;

  const loadAccountModels = useEnvironmentStore((state) => state.loadAccountModels);
  const catalog = useAccountModels(accountId);

  useEffect(() => {
    if (accountId) loadAccountModels(accountId);
  }, [accountId, loadAccountModels]);

  const model = agent.model
    ? (catalog.all.find((item) => item.id === agent.model)?.name ?? agent.model)
    : catalog.default.model
      ? `Pi’s default, ${catalog.default.model.name}`
      : "Pi’s default model";

  return (
    <Fact label="Model">
      {model}
      {agent.effort && (
        <span className="text-muted-foreground"> · {effortLabels[agent.effort]} effort</span>
      )}
    </Fact>
  );
}

function Instructions({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > instructionsPreviewLength;

  if (!text) return <p className="text-sm text-muted-foreground">No instructions yet.</p>;

  return (
    <div className="flex flex-col items-start gap-2">
      <p id="agent-instructions-text" className="text-sm break-words whitespace-pre-wrap">
        {long && !expanded ? `${text.slice(0, instructionsPreviewLength).trimEnd()}…` : text}
      </p>
      {long && (
        <Button
          type="button"
          variant="link"
          size="xs"
          aria-expanded={expanded}
          aria-controls="agent-instructions-text"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Show all instructions"}
        </Button>
      )}
    </div>
  );
}

function About({ agent, projects }: { agent: Bot; projects: ReadonlyArray<Project> }) {
  return (
    <section
      aria-labelledby="agent-about"
      className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-6 pb-2"
    >
      <h2 id="agent-about" className="text-sm font-medium">
        About {agent.name}
      </h2>
      <div className="flex flex-col gap-2">
        <h3 className="text-xs text-muted-foreground">Description</h3>
        <p className={`text-sm break-words ${agent.description ? "" : "text-muted-foreground"}`}>
          {agent.description || "No description yet."}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-xs text-muted-foreground">Instructions</h3>
        <Instructions text={agent.instructions} />
      </div>
      <dl className="grid grid-cols-1 gap-x-5 gap-y-6 sm:grid-cols-2">
        <ModelFact agent={agent} />
        <Fact label="Approvals">
          {agent.approvalMode === "ask"
            ? "Asks before every command or file edit"
            : "Follows the mission’s approval mode"}
        </Fact>
        <Fact label="Works in">{availabilityText(agent, projects)}</Fact>
        <Fact label="Added">{addedOn.format(new Date(agent.createdAt))}</Fact>
        <Fact label="Skills">{skillsText(agent)}</Fact>
        {agent.mcpServers.length > 0 && (
          <Fact label="MCP servers">{agent.mcpServers.join(", ")}</Fact>
        )}
      </dl>
    </section>
  );
}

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

export function AgentPage({ agentId }: { agentId: string }) {
  const { view } = useDesktopState();
  const { wallpaper } = useWallpaper();
  const navigate = useNavigate();
  const tab = usePageTab();
  const [deleting, setDeleting] = useState(false);

  if (view.status !== "ready") return null;
  const agent = view.snapshot.bots.find((bot) => bot.id === agentId && bot.archivedAt === null);

  if (!agent) return <MissingAgent />;
  const projects = view.snapshot.projects.filter((project) => project.archivedAt === null);

  return (
    <div className="relative flex flex-1 flex-col">
      <DitherHero wallpaper={wallpaper} />
      <header className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-6 pt-24 text-center">
        <AgentAvatarBadge avatar={botAvatar(agent)} className="size-20" />
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance break-words text-shadow-sm text-shadow-background">
          {agent.name}
        </h1>
        <p className="mt-1 text-sm break-words text-muted-foreground text-shadow-sm text-shadow-background">
          {agent.title}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            render={<Link to="/settings/agents/$agentId" params={{ agentId: agent.id }} />}
          >
            <IconSettingsSliderHor aria-hidden="true" />
            Edit agent
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setDeleting(true)}>
            <IconTrashCan aria-hidden="true" />
            Delete agent
          </Button>
        </div>
      </header>
      <NewMissionComposer key={agent.id} agent={agent} />
      <About agent={agent} projects={projects} />
      <ActivityOverview projects={projects} agent={agent} />
      <DeleteAgentDialog
        agent={agent}
        open={deleting}
        onOpenChange={setDeleting}
        onDeleted={() =>
          void navigate({ to: "/", search: {}, state: tab ? { replacesTab: tab } : undefined })
        }
      />
    </div>
  );
}
