import { BotId, ForgeProvider, MissionId, ProjectId } from "@chef/domain";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { Option, Schema } from "effect";

import { desktop } from "../shared/api";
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

const analyticsRoute = createRoute({ getParentRoute: () => rootRoute, path: "analytics" });

const pullRequestsRoute = createRoute({ getParentRoute: () => rootRoute, path: "pull-requests" });

const draftsRoute = createRoute({ getParentRoute: () => rootRoute, path: "drafts" });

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
    throw redirect({ to: "/settings/models/connections", replace: true });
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

const generalRoute = settingsPage("general");
const appearanceRoute = settingsPage("appearance");
const keybindsRoute = settingsPage("keybinds");
const notificationsRoute = settingsPage("notifications");
const devicesRoute = settingsPage("devices");
const agentsRoute = settingsPage("agents");
const newAgentRoute = settingsPage("agents/new");

const agentSettingsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "agents/$agentId",
  params: {
    parse: (params) => ({ agentId: Schema.decodeUnknownSync(BotId)(params.agentId) }),
  },
});

const behaviorRoute = settingsPage("behavior");
const modelsRoute = settingsPage("models");
const availableModelsRoute = settingsPage("models/available");
const modelConnectionsRoute = settingsPage("models/connections");
const rephraseRoute = settingsPage("rephrase");
const skillsRoute = settingsPage("skills");
const mcpRoute = settingsPage("mcp");
const extensionsRoute = settingsPage("extensions");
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

const missionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "missions/$missionId",
  params: {
    parse: (params) => ({ missionId: Schema.decodeUnknownSync(MissionId)(params.missionId) }),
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
  pullRequestsRoute,
  draftsRoute,
  analyticsRoute,
  settingsRoute.addChildren([
    settingsIndexRoute,
    generalRoute,
    appearanceRoute,
    keybindsRoute,
    notificationsRoute,
    devicesRoute,
    agentsRoute,
    newAgentRoute,
    agentSettingsRoute,
    behaviorRoute,
    modelsRoute,
    availableModelsRoute,
    modelConnectionsRoute,
    rephraseRoute,
    skillsRoute,
    mcpRoute,
    extensionsRoute,
    projectsRoute,
    projectRoute,
    sourceControlRoute,
    forgeRoute,
    archiveRoute,
    legacyAccountsRoute,
    legacyForgesRoute,
    legacyArchivedRoute,
  ]),
]);

export const router = createRouter({ routeTree, history: createHashHistory() });

export type PageMatch = (typeof router)["state"]["matches"][number];

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
