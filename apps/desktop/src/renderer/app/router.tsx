import { ProjectId, ThreadId } from "@chef/domain";
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { Schema } from "effect";

import { HomePage, NotFoundPage } from "../pages/home";
import {
  AgentAccountsSettings,
  AppearanceSettings,
  ForgesSettings,
  GeneralSettings,
  ProjectSettings,
  ProjectsSettings,
  ToolsSettings,
} from "../pages/settings";
import { ThreadPage } from "../pages/thread";
import { desktop } from "../shared/api";
import { Layout } from "./Layout";

let initialNavigation = true;

const rootRoute = createRootRoute({
  component: Layout,
  notFoundComponent: NotFoundPage,
  beforeLoad: async () => {
    if (!initialNavigation) return;
    initialNavigation = false;

    if (window.location.hash) return;
    const snapshot = await desktop.request({ type: "snapshot" }).catch(() => undefined);

    if (
      snapshot?.lastThreadId &&
      snapshot.threads.some((thread) => thread.id === snapshot.lastThreadId)
    ) {
      throw redirect({
        to: "/threads/$threadId",
        params: { threadId: snapshot.lastThreadId },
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
  validateSearch: (search: {
    projectId?: unknown;
    agentAccountId?: unknown;
  }): { projectId?: string; agentAccountId?: string } => {
    const projectId = Schema.decodeUnknownOption(ProjectId)(search.projectId);
    const agentAccountId = Schema.decodeUnknownOption(Schema.UUID)(search.agentAccountId);

    return {
      ...(projectId._tag === "Some" ? { projectId: projectId.value } : {}),
      ...(agentAccountId._tag === "Some" ? { agentAccountId: agentAccountId.value } : {}),
    };
  },
  component: () => {
    const { projectId, agentAccountId } = homeRoute.useSearch();

    return <HomePage initialProjectId={projectId} initialAgentAccountId={agentAccountId} />;
  },
});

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
  component: GeneralSettings,
});

const appearanceRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "appearance",
  component: AppearanceSettings,
});

const projectsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "projects",
  component: ProjectsSettings,
});

const projectRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "projects/$projectId",
  params: {
    parse: (params) => ({ projectId: Schema.decodeUnknownSync(ProjectId)(params.projectId) }),
  },
  component: () => <ProjectSettings projectId={projectRoute.useParams().projectId} />,
  errorComponent: () => <ProjectSettings projectId="" />,
});

const threadRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "threads/$threadId",
  params: {
    parse: (params) => ({ threadId: Schema.decodeUnknownSync(ThreadId)(params.threadId) }),
  },
  component: () => <ThreadPage threadId={threadRoute.useParams().threadId} />,
  errorComponent: () => <ThreadPage threadId="" />,
});

const forgesRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "forges",
  component: ForgesSettings,
});

const accountsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "accounts",
  component: AgentAccountsSettings,
});

const toolsRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "tools",
  component: ToolsSettings,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  threadRoute,
  settingsRoute.addChildren([
    settingsIndexRoute,
    generalRoute,
    appearanceRoute,
    projectsRoute,
    projectRoute,
    accountsRoute,
    forgesRoute,
    toolsRoute,
  ]),
]);

export const router = createRouter({ routeTree, history: createHashHistory() });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
