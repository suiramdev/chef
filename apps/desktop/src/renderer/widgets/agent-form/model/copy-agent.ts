import { type AgentMemoryFile, type Bot, botAvatar, type Skill } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";
import { create } from "zustand";

import { usePiAccountModels } from "../../../features/select-model";
import {
  desktop,
  localServerId,
  serverOf,
  type ServerView,
  useDesktopState,
  userMessage,
} from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";

export const thisComputer = "This computer";

interface CopyAgentState {
  readonly visit: number;
  readonly agentId: string | null;
  start(agentId: string): void;
  close(): void;
}

export const useCopyAgentStore = create<CopyAgentState>()((set) => ({
  visit: 0,
  agentId: null,
  start: (agentId) => set((state) => ({ visit: state.visit + 1, agentId })),
  close: () => set({ agentId: null }),
}));

export const copyAgent = (agentId: string) => useCopyAgentStore.getState().start(agentId);

export const isReady = ({ info, snapshot }: ServerView) =>
  info.status === "connected" && snapshot !== null;

export function useCopyBlocker(): (agentId: string) => string | undefined {
  const { servers, local } = useDesktopState();

  return (agentId) => {
    const sourceId = serverOf(agentId);
    const source = servers.find(({ info }) => info.id === sourceId);

    if (source && !isReady(source)) return `${source.info.name} isn't connected.`;
    if (sourceId === localServerId && local.connectionLost) return "Chef lost its local service.";

    const reachable =
      (sourceId !== localServerId && !local.connectionLost) ||
      servers.some((server) => server.info.id !== sourceId && isReady(server));

    return reachable ? undefined : "No other server is connected.";
  };
}

type Checked = {
  readonly memory: ReadonlyArray<AgentMemoryFile>;
  readonly skills: ReadonlyArray<Skill>;
  readonly wanted: ReadonlyArray<string>;
};

export type CopyCheck =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string; retry(): void }
  | {
      readonly status: "ready";
      readonly memory: ReadonlyArray<AgentMemoryFile>;
      readonly model: string | null;
      readonly skills: ReadonlyArray<string>;
      readonly connectors: ReadonlyArray<string>;
    };

async function wantedSkills({ id, skills }: Pick<Bot, "id" | "skills">) {
  if (skills.type === "none") return [];
  if (skills.type === "selected") return skills.names;
  const installed = await desktop.listSkills(0, { type: "all-projects" }, serverOf(id));

  return installed.map((skill) => skill.name);
}

export function useCopyCheck(agent: Bot, targetId: string): CopyCheck {
  const { view } = useDesktopState();
  const { accountId } = usePiAccountModels();
  const models = useEnvironmentStore((state) =>
    accountId ? state.accountModels[accountId] : undefined,
  );

  const refreshAccountModels = useEnvironmentStore((state) => state.refreshAccountModels);
  const [checked, setChecked] = useState<Checked>();
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    setChecked(undefined);
    setFailure(undefined);
    Promise.all([
      desktop.agentMemory(agent.id),
      desktop.listSkills(0, { type: "all-projects" }, targetId),
      wantedSkills(agent),
    ]).then(
      ([memory, skills, wanted]) => {
        if (active) setChecked({ memory, skills, wanted });
      },
      (cause: unknown) => {
        if (active) setFailure(userMessage(cause));
      },
    );

    return () => {
      active = false;
    };
  }, [agent, targetId, attempt]);

  const retry = useCallback(() => {
    if (accountId) refreshAccountModels(accountId);
    setAttempt((current) => current + 1);
  }, [accountId, refreshAccountModels]);

  const needsModels = agent.model !== null && accountId !== null;
  const problem = failure ?? (needsModels ? models?.error : undefined);

  if (problem !== undefined) return { status: "error", message: problem, retry };

  if (!checked || view.status !== "ready" || (needsModels && !models?.models))
    return { status: "loading" };

  const installed = new Set(checked.skills.map((skill) => skill.name));
  const connected = new Set(view.snapshot.mcpServers.map((server) => server.name));

  return {
    status: "ready",
    memory: checked.memory,
    model:
      agent.model === null || models?.models?.models.some((item) => item.id === agent.model)
        ? null
        : agent.model,
    skills: checked.wanted.filter((name) => !installed.has(name)),
    connectors: agent.mcpServers.filter((name) => !connected.has(name)),
  };
}

type CopyRequest = Parameters<typeof desktop.createBot>[0];

export async function copyRequest(
  agent: Bot,
  check: Extract<CopyCheck, { status: "ready" }>,
  chosen: Pick<Bot, "name" | "availability">,
): Promise<CopyRequest> {
  const memory = (await desktop.agentMemory(agent.id)).flatMap(({ name, content }) =>
    content === null ? [] : [{ name, content }],
  );

  const names =
    agent.skills.type === "selected"
      ? agent.skills.names.filter((name) => !check.skills.includes(name))
      : [];

  return {
    type: "create-bot",
    ...chosen,
    title: agent.title,
    description: agent.description,
    instructions: agent.instructions,
    image: agent.image,
    avatar: botAvatar(agent),
    harnessId: agent.harnessId,
    model: check.model === null ? agent.model : null,
    effort: agent.effort,
    approvalMode: agent.approvalMode,
    skills:
      agent.skills.type !== "selected"
        ? agent.skills
        : names.length > 0
          ? { type: "selected", names }
          : { type: "none" },
    mcpServers: agent.mcpServers.filter((name) => !check.connectors.includes(name)),
    memory: memory.length > 0 ? memory : undefined,
  };
}
