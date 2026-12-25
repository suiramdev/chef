import type { Bot, Mission, Project } from "@chef/domain";
import type { CommandScope, Snapshot } from "@chef/protocol";
import { useMemo, useSyncExternalStore } from "react";

import { environments, type EnvironmentView } from "./environments";
import { usePreferences } from "./preferences";

export function useEnvironments(): ReadonlyArray<EnvironmentView> {
  return useSyncExternalStore(
    environments.subscribe,
    environments.getSnapshot,
    environments.getSnapshot,
  );
}

export function useEnvironment(idOrKey: string | null | undefined): EnvironmentView | null {
  const all = useEnvironments();

  return (
    all.find(
      (environment) => environment.key === idOrKey || environment.environmentId === idOrKey,
    ) ?? null
  );
}

export const environmentParam = (environment: Pick<EnvironmentView, "environmentId" | "key">) =>
  environment.environmentId ?? environment.key;

export const isConnected = (environment: EnvironmentView | null): boolean =>
  environment?.state === "connected";

export const allows = (environment: EnvironmentView | null, scope: CommandScope): boolean =>
  environment?.hello?.scopes.includes(scope) ?? false;

export type Located<Item> = { readonly environment: EnvironmentView; readonly item: Item };

export function useMission(
  idOrKey: string,
  missionId: string,
): { environment: EnvironmentView | null; snapshot: Snapshot | null; mission: Mission | null } {
  const environment = useEnvironment(idOrKey);
  const snapshot = environment?.snapshot ?? null;

  return useMemo(
    () => ({
      environment,
      snapshot,
      mission: snapshot?.missions.find((mission) => mission.id === missionId) ?? null,
    }),
    [environment, missionId, snapshot],
  );
}

export function useSettingsServer(): EnvironmentView | null {
  const all = useEnvironments();
  const { settingsServer } = usePreferences();

  return (
    all.find((environment) => environment.key === settingsServer) ??
    all.find((environment) => environment.state === "connected") ??
    all[0] ??
    null
  );
}

export const liveBots = (snapshot: Snapshot | null): ReadonlyArray<Bot> =>
  (snapshot?.bots ?? [])
    .filter((bot) => bot.archivedAt === null)
    .toSorted((left, right) => left.position - right.position);

export const liveProjects = (snapshot: Snapshot | null): ReadonlyArray<Project> =>
  (snapshot?.projects ?? []).filter((project) => project.archivedAt === null);
