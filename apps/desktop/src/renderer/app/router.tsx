import { ProjectId, MissionId } from "@chef/domain";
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
  validateSearch: (search: { projectId?: unknown }): { projectId?: string } => {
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

const generalRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "general",
});

const devicesRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "devices",
});

const appearanceRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "appearance",
});

const keybindsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "keybinds",
});

const rephraseRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "rephrase",
});

const skillsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "skills",
});

const mcpRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "mcp",
});

const extensionsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "extensions",
});

const projectsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "projects",
});

const projectRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "projects/$projectId",
  params: {
    parse: (params) => ({ projectId: Schema.decodeUnknownSync(ProjectId)(params.projectId) }),
  },
});

const missionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "missions/$missionId",
  params: {
    parse: (params) => ({ missionId: Schema.decodeUnknownSync(MissionId)(params.missionId) }),
  },
});

const forgesRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "forges",
});

const accountsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "accounts",
});

const archivedRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "archived",
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  missionRoute,
  pullRequestsRoute,
  draftsRoute,
  analyticsRoute,
  settingsRoute.addChildren([
    settingsIndexRoute,
    generalRoute,
    devicesRoute,
    appearanceRoute,
    keybindsRoute,
    rephraseRoute,
    skillsRoute,
    mcpRoute,
    extensionsRoute,
    projectsRoute,
    projectRoute,
    accountsRoute,
    forgesRoute,
    archivedRoute,
  ]),
]);

export const router = createRouter({ routeTree, history: createHashHistory() });

export type PageMatch = (typeof router)["state"]["matches"][number];

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
