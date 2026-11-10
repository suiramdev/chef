import { IconChatBubble7 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChatBubble7";
import { IconCompassRound } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCompassRound";
import { IconDevices } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDevices";
import { IconEditSmall1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEditSmall1";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPieChart1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPieChart1";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconSettingsGear2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSettingsGear2";

import { AnalyticsPage } from "../pages/analytics";
import { DraftsPage } from "../pages/drafts";
import { HomePage, NotFoundPage } from "../pages/home";
import { MissionPage } from "../pages/mission";
import { PullRequestsPage } from "../pages/pull-requests";
import {
  AgentAccountsSettings,
  AppearanceSettings,
  ArchivedMissionsSettings,
  DevicesSettings,
  ExtensionsSettings,
  ForgesSettings,
  GeneralSettings,
  KeybindsSettings,
  McpSettings,
  ProjectSettings,
  ProjectsSettings,
  RephraseSettings,
  SkillsSettings,
} from "../pages/settings";
import type { DesktopView } from "../shared/api";
import type { PageMatch } from "./router";

export function pageKey(match: PageMatch) {
  if (match.routeId === "/") return `home:${match.search.projectId ?? ""}`;
  if (match.routeId === "/missions/$missionId") return `mission:${match.params.missionId}`;

  return match.routeId.startsWith("/settings") ? "settings" : `page:${match.pathname}`;
}

export function renderPage(match: PageMatch) {
  switch (match.routeId) {
    case "/":
      return <HomePage initialProjectId={match.search.projectId} />;
    case "/missions/$missionId":
      return <MissionPage missionId={match.paramsError ? "" : match.params.missionId} />;
    case "/pull-requests":
      return <PullRequestsPage />;
    case "/drafts":
      return <DraftsPage />;
    case "/analytics":
      return <AnalyticsPage />;
    case "/settings/general":
      return <GeneralSettings />;
    case "/settings/devices":
      return <DevicesSettings />;
    case "/settings/appearance":
      return <AppearanceSettings />;
    case "/settings/keybinds":
      return <KeybindsSettings />;
    case "/settings/rephrase":
      return <RephraseSettings />;
    case "/settings/skills":
      return <SkillsSettings />;
    case "/settings/mcp":
      return <McpSettings />;
    case "/settings/extensions":
      return <ExtensionsSettings />;
    case "/settings/projects":
      return <ProjectsSettings />;
    case "/settings/projects/$projectId":
      return <ProjectSettings projectId={match.paramsError ? "" : match.params.projectId} />;
    case "/settings/accounts":
      return <AgentAccountsSettings />;
    case "/settings/forges":
      return <ForgesSettings />;
    case "/settings/archived":
      return <ArchivedMissionsSettings />;
    default:
      return <NotFoundPage />;
  }
}

export function pageTitle(match: PageMatch, view: DesktopView) {
  if (match.routeId === "/") return "New mission";
  if (match.routeId === "/missions/$missionId")
    return (
      (view.status === "ready" &&
        view.snapshot.missions.find((mission) => mission.id === match.params.missionId)?.name) ||
      "Mission"
    );

  if (match.routeId === "/pull-requests") return "Change requests & issues";
  if (match.routeId === "/drafts") return "Drafts";
  if (match.routeId === "/analytics") return "Analytics";
  if (match.routeId === "/settings/devices") return "Devices";

  return match.routeId.startsWith("/settings") ? "Settings" : "Page not found";
}

export function PageIcon({ match }: { match: PageMatch }) {
  const Icon =
    match.routeId === "/"
      ? IconEditSmall1
      : match.routeId === "/missions/$missionId"
        ? IconChatBubble7
        : match.routeId === "/pull-requests"
          ? IconPullRequest
          : match.routeId === "/drafts"
            ? IconNoteText
            : match.routeId === "/analytics"
              ? IconPieChart1
              : match.routeId === "/settings/devices"
                ? IconDevices
                : match.routeId.startsWith("/settings")
                  ? IconSettingsGear2
                  : IconCompassRound;

  return <Icon aria-hidden="true" className="size-3.5 shrink-0" />;
}
