import {
  BotId,
  ForgeItemKind,
  ForgeProvider,
  MarketplaceSlug,
  ProjectId,
  Repository,
} from "@chef/domain";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { Option, Schema } from "effect";

import { validateSectionSearch } from "../pages/marketplace";
import { desktop, ScopedId } from "../shared/api";
import { Layout } from "./Layout";

let initialNavigation = true;

const rootRoute = createRootRoute({
  component: Layout,
  beforeLoad: async () => {
    if (!initialNavigation) return;
    initialNavigation = false;

    if (window.location.hash) return;
    const snapshot = await desktop.request({ type: "snapshot" }).catch(() => undefined);

    if (
      snapshot?.lastMissionId &&
      snapshot.missions.some((mission) => mission.id === snapshot.lastMissionId)
    ) {
      throw redirect({
        to: "/missions/$missionId",
        params: { missionId: snapshot.lastMissionId },
        replace: true,
      });
    }

    if (
      snapshot?.lastProjectId &&
      snapshot.projects.some((project) => project.id === snapshot.lastProjectId)
    ) {
      throw redirect({
        to: "/settings/projects/$projectId",
        params: { projectId: snapshot.lastProjectId },
        replace: true,
      });
    }
  },
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  // SAFETY: projectId null asks for a Mission outside any Project; absent leaves the choice to the composer.
  validateSearch: (search: { projectId?: unknown }): { projectId?: string | null } => {
    if (search.projectId === null) return { projectId: null };
    const projectId = Schema.decodeUnknownOption(ProjectId)(search.projectId);

    return Option.match(projectId, {
      onNone: () => ({}),
      onSome: (value) => ({ projectId: value }),
    });
  },
});

const contributionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "contributions",
  validateSearch: (search: { kind?: unknown }): { kind?: ForgeItemKind } =>
    Option.match(Schema.decodeUnknownOption(ForgeItemKind)(search.kind), {
      onNone: () => ({}),
      onSome: (kind) => ({ kind }),
    }),
});

const newContributionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "contributions/new",
  validateSearch: (search: { repositoryId?: unknown }): { repositoryId?: string } =>
    Option.match(Schema.decodeUnknownOption(Repository.fields.id)(search.repositoryId), {
      onNone: () => ({}),
      onSome: (repositoryId) => ({ repositoryId }),
    }),
});

const contributionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "contributions/$itemId",
});

const legacyPullRequestsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "pull-requests",
  beforeLoad: () => {
    throw redirect({ to: "/contributions", replace: true });
  },
});

const inboxRoute = createRoute({ getParentRoute: () => rootRoute, path: "inbox" });

const draftsRoute = createRoute({ getParentRoute: () => rootRoute, path: "drafts" });

const marketplaceRoute = createRoute({ getParentRoute: () => rootRoute, path: "marketplace" });

const marketplaceIndexRoute = createRoute({
  getParentRoute: () => marketplaceRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/marketplace/agents", replace: true });
  },
});

const marketplaceSection = <const Path extends string>(path: Path) =>
  createRoute({
    getParentRoute: () => marketplaceRoute,
    path,
    validateSearch: validateSectionSearch,
  });

const marketplaceAgentsRoute = marketplaceSection("agents");
const marketplaceSkillsRoute = marketplaceSection("skills");
const marketplaceConnectorsRoute = marketplaceSection("connectors");
const marketplacePluginsRoute = marketplaceSection("plugins");

const marketplaceAgentRoute = createRoute({
  getParentRoute: () => marketplaceRoute,
  path: "agents/$slug",
  params: {
    parse: (params) => ({ slug: Schema.decodeUnknownSync(MarketplaceSlug)(params.slug) }),
  },
});

const marketplaceSkillRoute = createRoute({
  getParentRoute: () => marketplaceRoute,
  path: "skills/$name",
  params: {
    parse: (params) => ({ name: Schema.decodeUnknownSync(MarketplaceSlug)(params.name) }),
  },
});

const marketplaceConnectorRoute = createRoute({
  getParentRoute: () => marketplaceRoute,
  path: "connectors/$slug",
  params: {
    parse: (params) => ({ slug: Schema.decodeUnknownSync(MarketplaceSlug)(params.slug) }),
  },
});

const marketplacePluginRoute = createRoute({
  getParentRoute: () => marketplaceRoute,
  path: "plugins/$slug",
  params: {
    parse: (params) => ({ slug: Schema.decodeUnknownSync(MarketplaceSlug)(params.slug) }),
  },
});

const pluginPageRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "plugins/$pluginId/$",
});

const pluginAddressRoute = createRoute({ getParentRoute: () => rootRoute, path: "$" });

const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: "settings" });

const settingsIndexRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/settings/general", replace: true });
  },
});

const settingsPage = <const Path extends string>(path: Path) =>
  createRoute({ getParentRoute: () => settingsRoute, path });

const legacyAccountsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "accounts",
  beforeLoad: () => {
    throw redirect({ to: "/settings/models", replace: true });
  },
});

const legacyForgesRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "forges",
  beforeLoad: () => {
    throw redirect({ to: "/settings/source-control", replace: true });
  },
});

const legacyArchivedRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "archived",
  beforeLoad: () => {
    throw redirect({ to: "/settings/archive", replace: true });
  },
});

const legacyServersRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "servers",
  beforeLoad: () => {
    throw redirect({ to: "/settings/connections", replace: true });
  },
});

const legacyDevicesRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "devices",
  beforeLoad: () => {
    throw redirect({ to: "/settings/connections", replace: true });
  },
});

const generalRoute = settingsPage("general");
const appearanceRoute = settingsPage("appearance");
const keybindsRoute = settingsPage("keybinds");
const notificationsRoute = settingsPage("notifications");
const connectionsRoute = settingsPage("connections");
const agentsRoute = settingsPage("agents");

const legacyNewAgentRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "agents/new",
  beforeLoad: () => {
    throw redirect({ to: "/settings/agents", replace: true });
  },
});

const agentSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "agents/$agentId",
  params: {
    parse: (params) => ({ agentId: Schema.decodeUnknownSync(BotId)(params.agentId) }),
  },
});

const behaviorRoute = settingsPage("behavior");
const credentialsRoute = settingsPage("credentials");
const modelsRoute = settingsPage("models");
const availableModelsRoute = settingsPage("models/available");

const legacyModelConnectionsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "models/connections",
  beforeLoad: () => {
    throw redirect({ to: "/settings/models", replace: true });
  },
});

const rephraseRoute = settingsPage("rephrase");
const voiceRoute = settingsPage("voice");

const legacySkillsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "skills",
  beforeLoad: () => {
    throw redirect({ to: "/marketplace/skills", search: { view: "installed" }, replace: true });
  },
});

const legacyMcpRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "mcp",
  beforeLoad: () => {
    throw redirect({ to: "/marketplace/connectors", search: { view: "installed" }, replace: true });
  },
});

const legacyExtensionsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "extensions",
  beforeLoad: () => {
    throw redirect({ to: "/marketplace/plugins", search: { view: "installed" }, replace: true });
  },
});

const projectsRoute = settingsPage("projects");

const projectRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "projects/$projectId",
  params: {
    parse: (params) => ({ projectId: Schema.decodeUnknownSync(ProjectId)(params.projectId) }),
  },
});

const sourceControlRoute = settingsPage("source-control");

const forgeRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "source-control/$forge",
  params: {
    parse: (params) => ({ forge: Schema.decodeUnknownSync(ForgeProvider)(params.forge) }),
  },
});

const archiveRoute = settingsPage("archive");
const pluginSettingsRoute = settingsPage("plugins/$pluginId");

const missionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "missions/$missionId",
  params: {
    parse: (params) => ({ missionId: Schema.decodeUnknownSync(ScopedId)(params.missionId) }),
  },
});

const agentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "agents/$agentId",
  params: {
    parse: (params) => ({ agentId: Schema.decodeUnknownSync(BotId)(params.agentId) }),
  },
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  missionRoute,
  agentRoute,
  contributionsRoute,
  newContributionRoute,
  contributionRoute,
  legacyPullRequestsRoute,
  inboxRoute,
  draftsRoute,
  pluginPageRoute,
  pluginAddressRoute,
  marketplaceRoute.addChildren([
    marketplaceIndexRoute,
    marketplaceAgentsRoute,
    marketplaceAgentRoute,
    marketplaceSkillsRoute,
    marketplaceSkillRoute,
    marketplaceConnectorsRoute,
    marketplaceConnectorRoute,
    marketplacePluginsRoute,
    marketplacePluginRoute,
  ]),
  settingsRoute.addChildren([
    settingsIndexRoute,
    generalRoute,
    appearanceRoute,
    keybindsRoute,
    notificationsRoute,
    connectionsRoute,
    legacyServersRoute,
    legacyDevicesRoute,
    agentsRoute,
    legacyNewAgentRoute,
    agentSettingsRoute,
    behaviorRoute,
    credentialsRoute,
    modelsRoute,
    availableModelsRoute,
    legacyModelConnectionsRoute,
    rephraseRoute,
    voiceRoute,
    projectsRoute,
    projectRoute,
    sourceControlRoute,
    forgeRoute,
    archiveRoute,
    pluginSettingsRoute,
    legacyAccountsRoute,
    legacyForgesRoute,
    legacyArchivedRoute,
    legacySkillsRoute,
    legacyMcpRoute,
    legacyExtensionsRoute,
  ]),
]);

export const router = createRouter({ routeTree, history: createHashHistory() });

export const chefPaths: ReadonlySet<string> = new Set(
  Object.keys(router.routesByPath).map((path) => `/${path.split("/")[1]}`),
);

export type PageMatch = (typeof router)["state"]["matches"][number];

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
