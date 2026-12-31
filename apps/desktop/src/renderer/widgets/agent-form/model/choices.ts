import { allSkills, type McpServer, type Skill } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import type { AgentDraft, AgentEditor } from "./editor";

type AvailabilityEditor = {
  readonly value: Pick<AgentDraft, "availability">;
  change(patch: Pick<AgentDraft, "availability">): void;
};

export type Choice = {
  key: string;
  label: string;
  description?: string;
  badge?: string;
};

export interface Choices {
  readonly items: ReadonlyArray<Choice>;
  readonly picked: ReadonlyArray<string>;
  pick(key: string, on: boolean): void;
  pickAll(on: boolean): void;
}

const toggled = (list: ReadonlyArray<string>, key: string, on: boolean) =>
  on ? [...list.filter((item) => item !== key), key] : list.filter((item) => item !== key);

export function useProjectChoices(editor: AvailabilityEditor): Choices {
  const { view } = useDesktopState();
  const { availability } = editor.value;
  const projects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const ids = projects.map((project) => project.id);
  const picked =
    availability.type === "everywhere"
      ? ids
      : availability.type === "outside-projects"
        ? []
        : availability.projectIds;

  return {
    items: projects.map((project) => ({ key: project.id, label: project.name })),
    picked,
    pick: (projectId, on) => {
      const projectIds = toggled(picked, projectId, on);

      editor.change({
        availability:
          projectIds.length === 0
            ? { type: "outside-projects" }
            : ids.every((item) => projectIds.includes(item))
              ? { type: "everywhere" }
              : { type: "selected-projects", projectIds },
      });
    },
    pickAll: (on) =>
      editor.change({ availability: { type: on ? "everywhere" : "outside-projects" } }),
  };
}

export type SkillsLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; skills: ReadonlyArray<Skill> };

export function useInstalledSkills() {
  const [load, setLoad] = useState<SkillsLoad>({ status: "loading" });

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });

    try {
      setLoad({ status: "ready", skills: await desktop.listSkills(0, { type: "all-projects" }) });
    } catch (failure) {
      setLoad({ status: "error", message: userMessage(failure) });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { load, refresh };
}

export function useSkillChoices(editor: AgentEditor, load: SkillsLoad): Choices {
  const { skills } = editor.value;
  const installed = load.status === "ready" ? load.skills : [];
  const installedNames = installed.map((skill) => skill.name);
  const picked =
    skills.type === "all" ? installedNames : skills.type === "none" ? [] : skills.names;

  return {
    items: [
      ...installed.map((skill) => ({
        key: skill.name,
        label: skill.name,
        description: skill.description || undefined,
      })),
      ...picked
        .filter((name) => !installedNames.includes(name))
        .map((name) => ({ key: name, label: name, badge: "Not installed" })),
    ],
    picked,
    pick: (name, on) => {
      const names = toggled(picked, name, on);
      const everything = installedNames.every((item) => names.includes(item));

      editor.change({
        skills:
          names.length === 0
            ? { type: "none" }
            : everything && names.length === installedNames.length
              ? allSkills
              : { type: "selected", names },
      });
    },
    pickAll: (on) => editor.change({ skills: on ? allSkills : { type: "none" } }),
  };
}

function serverNote(server: McpServer | undefined) {
  if (!server) return "Not set up";
  if (!server.enabled) return "Turned off";

  return undefined;
}

export function useConnectorChoices(editor: AgentEditor): Choices {
  const { view } = useDesktopState();
  const servers = view.status === "ready" ? view.snapshot.mcpServers : [];
  const { mcpServers } = editor.value;
  const items: ReadonlyArray<Choice> = [
    ...servers.map((server) => ({
      key: server.name,
      label: server.name,
      description: server.description || undefined,
      badge: serverNote(server),
    })),
    ...mcpServers
      .filter((name) => !servers.some((server) => server.name === name))
      .map((name) => ({ key: name, label: name, badge: serverNote(undefined) })),
  ];

  return {
    items,
    picked: mcpServers,
    pick: (name, on) => editor.change({ mcpServers: toggled(mcpServers, name, on) }),
    pickAll: (on) => editor.change({ mcpServers: on ? items.map((item) => item.key) : [] }),
  };
}
