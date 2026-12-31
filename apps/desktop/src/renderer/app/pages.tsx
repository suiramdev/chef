import { forgeCopy, forgeKindOf } from "@chef/client-runtime/forge-copy";
import { forgeItemTab, onForgeItemRenamed } from "@chef/client-runtime/forge-item-summaries";
import { botAvatar } from "@chef/domain";

import { AgentPage } from "../pages/agent";
import { ContributionsPage, ItemPage, NewPullRequestPage } from "../pages/contributions";
import { DraftsPage } from "../pages/drafts";
import { HomePage, NotFoundPage } from "../pages/home";
import { InboxPage } from "../pages/inbox";
import {
  MarketplaceAgentDetails,
  MarketplaceAgents,
  MarketplaceConnectorDetails,
  MarketplaceConnectors,
  MarketplacePluginDetails,
  MarketplacePlugins,
  MarketplaceSkillDetails,
  MarketplaceSkills,
} from "../pages/marketplace";
import { MissionPage } from "../pages/mission";
import {
  AgentSettings,
  AgentsSettings,
  AppearanceSettings,
  ArchiveSettings,
  AvailableModelsSettings,
  BehaviorSettings,
  ConnectionsSettings,
  CredentialsSettings,
  ForgeSettings,
  GeneralSettings,
  KeybindsSettings,
  ModelsSettings,
  NotificationsSettings,
  PluginSettings,
  ProjectSettings,
  ProjectsSettings,
  RephraseSettings,
  SourceControlSettings,
} from "../pages/settings";
import { serverOf, useDesktopState, type DesktopView, type ServerView } from "../shared/api";
import { PluginPartIcon, ReplaceableArea } from "../shared/plugins";
import { usePageTabsStore } from "./page-tabs";
import { PageIconView } from "./pages-view";
import { PluginPage, usePluginPages } from "./PluginPage";
import { RemotePage } from "./RemotePage";
import type { PageMatch } from "./router";

onForgeItemRenamed(() => usePageTabsStore.setState(({ tabs }) => ({ tabs: [...tabs] })));

export function pageKey(match: PageMatch) {
  if (match.routeId === "/")
    return `home:${match.search.projectId === null ? "none" : (match.search.projectId ?? "")}`;

  if (match.routeId === "/missions/$missionId") return `mission:${match.params.missionId}`;

  if (match.routeId === "/plugins/$pluginId/$")
    return `plugin:${match.params.pluginId}/${match.params._splat?.split("/")[0]}`;

  if (match.routeId === "/$") return `page:/${match.params._splat?.split("/")[0]}`;

  if (match.routeId.startsWith("/marketplace")) return "marketplace";

  return match.routeId.startsWith("/settings") ? "settings" : `page:${match.pathname}`;
}

export function renderPage(match: PageMatch) {
  switch (match.routeId) {
    case "/":
      return (
        <ReplaceableArea place="home" shared={{ projectId: match.search.projectId ?? null }}>
          <HomePage initialProjectId={match.search.projectId} />
        </ReplaceableArea>
      );
    case "/missions/$missionId":
      return match.paramsError ? (
        <MissionPage missionId="" />
      ) : (
        <RemotePage id={match.params.missionId} noun="Mission">
          <MissionPage missionId={match.params.missionId} />
        </RemotePage>
      );
    case "/agents/$agentId":
      return match.paramsError ? (
        <AgentPage agentId="" />
      ) : (
        <RemotePage id={match.params.agentId} noun="Agent">
          <AgentPage agentId={match.params.agentId} />
        </RemotePage>
      );
    case "/contributions":
      return <ContributionsPage kind={match.search.kind ?? "pull-request"} />;
    case "/contributions/new":
      return <NewPullRequestPage repositoryId={match.search.repositoryId} />;
    case "/contributions/$itemId":
      return <ItemPage itemId={match.params.itemId} />;
    case "/inbox":
      return <InboxPage />;
    case "/drafts":
      return <DraftsPage />;
    case "/plugins/$pluginId/$":
      return <PluginPage pluginId={match.params.pluginId} splat={match.params._splat} />;
    case "/$":
      return <PluginPage splat={match.params._splat} />;
    case "/marketplace/agents":
      return <MarketplaceAgents search={match.search} />;
    case "/marketplace/agents/$slug":
      return <MarketplaceAgentDetails slug={match.paramsError ? "" : match.params.slug} />;
    case "/marketplace/skills":
      return <MarketplaceSkills search={match.search} />;
    case "/marketplace/skills/$name":
      return <MarketplaceSkillDetails name={match.paramsError ? "" : match.params.name} />;
    case "/marketplace/connectors":
      return <MarketplaceConnectors search={match.search} />;
    case "/marketplace/connectors/$slug":
      return <MarketplaceConnectorDetails slug={match.paramsError ? "" : match.params.slug} />;
    case "/marketplace/plugins":
      return <MarketplacePlugins search={match.search} />;
    case "/marketplace/plugins/$slug":
      return <MarketplacePluginDetails slug={match.paramsError ? "" : match.params.slug} />;
    case "/settings/general":
      return <GeneralSettings />;
    case "/settings/appearance":
      return <AppearanceSettings />;
    case "/settings/keybinds":
      return <KeybindsSettings />;
    case "/settings/notifications":
      return <NotificationsSettings />;
    case "/settings/connections":
      return <ConnectionsSettings />;
    case "/settings/agents":
      return <AgentsSettings />;
    case "/settings/agents/$agentId":
      return <AgentSettings agentId={match.paramsError ? "" : match.params.agentId} />;
    case "/settings/behavior":
      return <BehaviorSettings />;
    case "/settings/credentials":
      return <CredentialsSettings />;
    case "/settings/models":
      return <ModelsSettings />;
    case "/settings/models/available":
      return <AvailableModelsSettings />;
    case "/settings/rephrase":
      return <RephraseSettings />;
    case "/settings/projects":
      return <ProjectsSettings />;
    case "/settings/projects/$projectId":
      return <ProjectSettings projectId={match.paramsError ? "" : match.params.projectId} />;
    case "/settings/source-control":
      return <SourceControlSettings />;
    case "/settings/source-control/$forge":
      return <ForgeSettings forge={match.paramsError ? undefined : match.params.forge} />;
    case "/settings/archive":
      return <ArchiveSettings />;
    case "/settings/plugins/$pluginId":
      return <PluginSettings pluginId={match.params.pluginId} />;
    default:
      return <NotFoundPage />;
  }
}

function newRequestTitle(
  { search }: Extract<PageMatch, { routeId: "/contributions/new" }>,
  view: DesktopView,
): string {
  const repositories =
    view.status === "ready"
      ? view.snapshot.projects.flatMap((project) => project.repositories)
      : [];

  const repository = repositories.find((item) => item.id === search.repositoryId);

  return `New ${forgeCopy(repository?.provider ?? forgeKindOf(repositories.map((item) => item.provider))).request}`;
}

function snapshotOf(id: string, view: DesktopView, servers: ReadonlyArray<ServerView>) {
  return (
    servers.find((server) => server.info.id === serverOf(id))?.snapshot ??
    (view.status === "ready" ? view.snapshot : null)
  );
}

export function pageTitle(
  match: PageMatch,
  view: DesktopView,
  servers: ReadonlyArray<ServerView>,
  pluginPageAt: ReturnType<typeof usePluginPages>,
) {
  if (match.routeId === "/") return "New mission";
  if (match.routeId === "/missions/$missionId") {
    const missionId = match.params.missionId;

    return (
      snapshotOf(missionId, view, servers)?.missions.find((mission) => mission.id === missionId)
        ?.name || "Mission"
    );
  }

  if (match.routeId === "/agents/$agentId")
    return (
      snapshotOf(match.params.agentId, view, servers)?.bots.find(
        (bot) => bot.id === match.params.agentId,
      )?.name || "Agent"
    );

  if (match.routeId === "/contributions") return "Contributions";
  if (match.routeId === "/contributions/new") return newRequestTitle(match, view);
  if (match.routeId === "/contributions/$itemId") return forgeItemTab(match.params.itemId).title;
  if (match.routeId === "/inbox") return "Inbox";
  if (match.routeId === "/drafts") return "Drafts";
  if (match.routeId === "/plugins/$pluginId/$")
    return (
      pluginPageAt({ pluginId: match.params.pluginId, splat: match.params._splat }).page?.title ??
      "Plug-in page"
    );

  if (match.routeId === "/$")
    return pluginPageAt({ splat: match.params._splat }).page?.title ?? "Page not found";

  if (match.routeId.startsWith("/marketplace")) return "Marketplace";

  return match.routeId.startsWith("/settings") ? "Settings" : "Page not found";
}

function AgentPageIcon({ agentId }: { agentId: string }) {
  const { view, servers } = useDesktopState();
  const agent = snapshotOf(agentId, view, servers)?.bots.find((bot) => bot.id === agentId);

  return <PageIconView page="agent" avatar={agent && botAvatar(agent)} />;
}

export function PageIcon({ match }: { match: PageMatch }) {
  const pluginPageAt = usePluginPages();

  if (match.routeId === "/agents/$agentId")
    return <AgentPageIcon agentId={match.paramsError ? "" : match.params.agentId} />;

  if (match.routeId === "/plugins/$pluginId/$")
    return (
      <PluginPartIcon
        part={
          pluginPageAt({ pluginId: match.params.pluginId, splat: match.params._splat }).page ?? {
            onFailure: () => {},
          }
        }
        className="size-3.5 shrink-0"
      />
    );

  const addressed = match.routeId === "/$" && pluginPageAt({ splat: match.params._splat }).page;

  if (addressed) return <PluginPartIcon part={addressed} className="size-3.5 shrink-0" />;

  const page =
    match.routeId === "/"
      ? "home"
      : match.routeId === "/missions/$missionId"
        ? "mission"
        : match.routeId.startsWith("/contributions")
          ? match.routeId === "/contributions/$itemId" &&
            forgeItemTab(match.params.itemId).kind === "issue"
            ? "issue"
            : "pull-request"
          : match.routeId === "/inbox" || match.routeId === "/drafts"
            ? match.routeId === "/inbox"
              ? "inbox"
              : "drafts"
            : match.routeId.startsWith("/marketplace")
              ? "marketplace"
              : match.routeId.startsWith("/settings")
                ? "settings"
                : "unknown";

  return <PageIconView page={page} />;
}
