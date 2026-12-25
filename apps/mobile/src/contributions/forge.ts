import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { type ItemPrompt, withRepository } from "@chef/client-runtime/forge-item-prompts";
import { forgeRepositoryKey, forgeRepositoryTarget } from "@chef/client-runtime/forge-repository";
import type {
  ForgeItemAction,
  ForgeItemDetail,
  ForgeItemTarget,
  ForgeRepositoryTarget,
  ForgeReviewComment,
  Mission,
  Project,
} from "@chef/domain";
import { Option } from "effect";
import { router } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { EnvironmentView } from "../model/environments";
import { seedMission } from "../model/new-mission";
import { forget, useRemote, useSend } from "../model/remote";
import { environmentParam, liveProjects } from "../model/use-environments";

const pollEvery = 30_000;

export function openItem(environment: EnvironmentView, item: ForgeItemTarget): void {
  router.push({
    pathname: "/env/[environmentId]/item/[itemId]",
    params: { environmentId: environmentParam(environment), itemId: forgeItemId(item) },
  });
}

export function useForgeItem(environment: EnvironmentView | null, target: ForgeItemTarget | null) {
  const remote = useRemote(
    environment?.key,
    target ? { type: "forge-item", item: target } : null,
    "forge-item",
    { timeoutMs: 45_000 },
  );

  const { busy, pending, send } = useSend(environment?.key);
  const detail = remote.value?.item;
  const key = environment?.key;
  const { refresh } = remote;

  const act = useCallback(
    async (action: ForgeItemAction, tag: string = action.type): Promise<boolean> => {
      if (!target || !key) return false;
      const done = await send({ type: "act-on-forge-item", item: target, action }, "ack", {
        tag,
        timeoutMs: 60_000,
      });

      if (!done) return false;
      forget(`${key} {"type":"forge-items"`);
      await refresh();

      return true;
    },
    [key, refresh, send, target],
  );

  const polling =
    detail?.state === "open" &&
    (detail.pullRequest?.checks.some((check) => check.state === "pending") ?? false);

  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => void refresh(), pollEvery);

    return () => clearInterval(timer);
  }, [polling, refresh]);

  return { detail, error: remote.error, loading: remote.loading, refresh, act, busy, pending };
}

export type ItemActions = ReturnType<typeof useForgeItem>;

export type ReviewDraft = ForgeReviewComment & {
  readonly id: string;
  readonly headCommit: string;
};

const none: ReadonlyArray<ReviewDraft> = [];
const drafts = new Map<string, ReadonlyArray<ReviewDraft>>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => listeners.delete(listener);
};

export function changeReview(
  itemId: string,
  change: (drafts: ReadonlyArray<ReviewDraft>) => ReadonlyArray<ReviewDraft>,
): void {
  drafts.set(itemId, change(drafts.get(itemId) ?? none));

  for (const listener of listeners) listener();
}

export function useReview(itemId: string): ReadonlyArray<ReviewDraft> {
  const read = () => drafts.get(itemId) ?? none;

  return useSyncExternalStore(subscribe, read, read);
}

const viewed = new Map<string, ReadonlySet<string>>();

export function useViewed(itemId: string) {
  const [paths, setPaths] = useState<ReadonlySet<string>>(() => viewed.get(itemId) ?? new Set());

  return {
    paths,
    toggle: (path: string) => {
      const next = new Set(paths);

      if (!next.delete(path)) next.add(path);
      viewed.set(itemId, next);
      setPaths(next);
    },
  };
}

export function projectOf(
  environment: EnvironmentView,
  detail: Pick<ForgeItemDetail, "projectId">,
): Project | null {
  return (
    liveProjects(environment.snapshot).find((project) => project.id === detail.projectId) ?? null
  );
}

export function startMission(
  environment: EnvironmentView,
  detail: ForgeItemDetail,
  prompt: ItemPrompt,
): void {
  const project = projectOf(environment, detail);

  if (!project) return;
  const { repositoryId, pullRequest } = detail;
  const repository =
    project.repositories.length > 1
      ? project.repositories.find((entry) => entry.id === repositoryId)
      : undefined;

  seedMission({
    server: environment.key,
    projectId: project.id,
    prompt: repository ? withRepository(prompt, repository) : prompt,
    branches:
      pullRequest && repositoryId && pullRequest.headRepository === detail.repository
        ? { [repositoryId]: pullRequest.headBranch }
        : undefined,
  });

  router.push("/new");
}

export type ProjectRepository = {
  readonly key: string;
  readonly target: ForgeRepositoryTarget;
  readonly repositoryIds: ReadonlyArray<string>;
};

export function forgeRepositories(environment: EnvironmentView): ReadonlyArray<ProjectRepository> {
  const found = new Map<string, ProjectRepository>();

  for (const { id, ...repository } of liveProjects(environment.snapshot).flatMap(
    (project) => project.repositories,
  )) {
    const target = Option.getOrUndefined(forgeRepositoryTarget(repository));

    if (!target || (target.provider !== "github" && target.provider !== "gitlab")) continue;
    const key = forgeRepositoryKey(target);
    const known = found.get(key);
    found.set(key, { key, target, repositoryIds: [...(known?.repositoryIds ?? []), id] });
  }

  return [...found.values()].toSorted((left, right) =>
    left.target.repository.localeCompare(right.target.repository),
  );
}

export function missionBranches(
  missions: ReadonlyArray<Mission>,
  { repositoryIds }: ProjectRepository,
): ReadonlyMap<string, Mission> {
  const branches = new Map<string, Mission>();

  for (const mission of missions
    .filter((entry) => entry.archivedAt === null)
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt)))
    for (const { repositoryId, branch } of mission.workspaces)
      if (branch && repositoryIds.includes(repositoryId) && !branches.has(branch))
        branches.set(branch, mission);

  return branches;
}
