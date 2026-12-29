import { expect, test } from "bun:test";

import { createElement } from "react";

import { definePlugin as defineApp, type Mission } from "../src/app";
import { definePlugin, type OperationName, type PluginApi } from "../src/daemon";
import { operationNames } from "../src/targets";

interface PotApi extends PluginApi {
  methods: { stir: (by: number) => number };
  events: { stirred: number };
}

test("one description types both sides of a plug-in", () => {
  const daemon = definePlugin<PotApi>((chef) => {
    chef.method("stir", (by) => by + 1);
    // @ts-expect-error the description has no such method
    chef.method("fry", () => 1);
    // @ts-expect-error the event carries a number
    chef.emit("stirred", "three");
  });

  const app = defineApp<PotApi>(async (chef) => {
    chef.on("stirred", (total) => total.toFixed());
    // @ts-expect-error the method takes a number
    const total: number = await chef.call("stir", "two");

    total.toFixed();
  });

  expect([typeof daemon, typeof app]).toEqual(["function", "function"]);
});

test("a plug-in that adds to menus, rows, the sidebar and Settings still type-checks", () => {
  const app = defineApp((chef) => {
    chef.button("mission-menu", {
      id: "taste",
      label: "Taste",
      icon: () => null,
      onPress: ({ mission }) => chef.archiveMission(mission.id),
    });

    chef.button("message-menu", {
      id: "quote",
      label: "Quote",
      icon: () => null,
      onPress: ({ message, missionId, agentId }) => {
        const { id, serverId, text, sentAt, sentBy } = message;
        const agent: string | null = sentBy.type === "agent" ? sentBy.agentId : agentId;
        const others: "user" | "chef" | null = sentBy.type === "agent" ? null : sentBy.type;

        void [id.concat(serverId, text), Date.parse(sentAt), missionId, agent, others];
      },
    });

    for (const place of ["sidebar", "settings"] as const)
      chef.section(place, { id: "shelf", title: "Shelf", component: () => null });

    chef.missionBadge({
      id: "taste",
      title: "Taste",
      useBadge: ({ archived }) =>
        archived ? null : { label: "Fresh", icon: () => null, tone: "success" },
    });

    // @ts-expect-error Chef has no such place
    void (() => chef.section("attic", { id: "a", title: "A", component: () => null }));
    chef.onDispose(() => chef.href({ type: "plugin-settings" }));
  });

  expect(typeof app).toBe("function");
});

test("a plug-in that replaces areas still type-checks", () => {
  const app = defineApp((chef) => {
    chef.area("sidebar", {
      component: ({ collapsed, Original }) => (collapsed ? null : createElement(Original)),
    });

    chef.area("home", { component: ({ projectId }) => projectId?.toUpperCase() ?? "Home" });

    chef.area("mission-header", {
      component: ({ mission, sidebarOpen, setSidebarOpen }) =>
        createElement("button", { onClick: () => setSidebarOpen(!sidebarOpen) }, mission.name),
    });

    // @ts-expect-error Chef has no such area
    void (() => chef.area("attic", { component: () => null }));
  });

  expect(typeof app).toBe("function");
});

test("a plug-in reads whether a mission is being prepared and how its last run ended", () => {
  const ending = ({ preparing, lastRun }: Mission) => {
    const ready: boolean = !preparing;

    if (!lastRun) return [ready, lastRun satisfies null | undefined];
    const result: "completed" | "failed" | "stopped" | "interrupted" = lastRun.result;

    return [ready, result, Date.parse(lastRun.endedAt)];
  };

  const app = defineApp((chef) => {
    const useEndings = () => chef.useMissions().map(ending);

    chef.button("mission-header", {
      id: "ending",
      label: "Ending",
      icon: () => null,
      onPress: ({ mission }) => void ending(mission),
    });

    return void useEndings;
  });

  const daemon = definePlugin((chef) => {
    chef.method("endings", async () => (await chef.missions()).map(ending).length);
  });

  expect([typeof app, typeof daemon]).toEqual(["function", "function"]);
});

test("a plug-in written for the first stable version still type-checks", () => {
  const app = defineApp((chef) => {
    const useBoard = () => {
      const servers = new Map(
        chef.useServers().map(({ id, name, connected }) => [id, connected ? name : null]),
      );

      const projects = chef.useProjects().map(({ id, serverId, name, archived, repositories }) => ({
        text: [
          id,
          serverId,
          name,
          ...repositories.flatMap((item) => [item.id, item.name, item.path]),
        ],
        shown: archived ? 0 : 1,
      }));

      const agents = chef
        .useAgents()
        .map(({ id, serverId, name, title, description, archived }) => ({
          text: [id, serverId, name, title, description],
          shown: archived ? 0 : 1,
        }));

      const missions = chef.useMissions().map((mission) => {
        const status: "idle" | "working" | "waiting" = mission.status;
        const branches: ReadonlyArray<string | null> = mission.workspaces.map(
          ({ branch }) => branch,
        );

        const owner: string | null = mission.agentId;
        const project: string | null = mission.projectId;

        return {
          text: [mission.id, mission.name, servers.get(mission.serverId)],
          paths: mission.workspaces.map(({ repositoryId, path }) => repositoryId.concat(path)),
          at: Date.parse(mission.lastActivityAt),
          flags: [mission.unread, mission.archived] satisfies ReadonlyArray<boolean>,
          more: { status, branches, owner, project },
        };
      });

      return { projects, agents, missions };
    };

    const act = async () => {
      await chef.startMission({ prompt: "Cook", serverId: "local" });
      const mission = await chef.startMission({ prompt: "Cook", projectId: null, agentId: null });

      await chef.sendMessage(mission.id, "Season it");
      await chef.archiveMission(mission.id);
      await chef.unarchiveMission(mission.id);
      chef.open({ type: "mission", missionId: mission.id });
    };

    chef.missionTab({ id: "rice", title: "Rice", component: ({ mission }) => mission.serverId });

    return void [useBoard, act];
  });

  const daemon = definePlugin((chef) => {
    chef.operation("mission.start", async (next, { prompt, startedBy, ...mission }) => {
      const { id, name } = await next({ ...mission, startedBy, prompt: prompt.trim() });

      return [startedBy.type, id.concat(name)];
    });

    chef.operation("mission.archive", async (next, { missionId }) => {
      const mission = (await chef.missions()).find(({ id }) => id === missionId);

      if (mission?.status === "working") throw new Error("It is still working");
      await next({ missionId });
    });

    chef.operation("message.send", async (next, { to, sentBy, text }) => {
      const reached: string = to.type === "mission" ? to.missionId : to.agentId;
      const from: string | null = sentBy.type === "agent" ? sentBy.missionId : null;

      await next({ to, sentBy, text: [text, reached, from].join(" ") });
    });

    chef.operation(
      "changes.commit",
      async (next, { missionId, repositoryId, message, amend, push }) => {
        const { commit } = await next({ missionId, repositoryId, message, amend, push });

        return commit.slice(0, 7);
      },
    );

    chef.operation("pull-request.open", async (next, input) => {
      const { number, url } =
        input.from === "mission"
          ? await next({
              from: "mission",
              missionId: input.missionId,
              repositoryId: input.repositoryId,
              title: input.title,
              body: input.body,
            })
          : await next({
              from: "branch",
              repository: input.repository,
              base: input.base,
              head: input.head,
              title: input.title,
              body: input.body,
              draft: input.draft,
              reviewers: input.reviewers,
              assignees: input.assignees,
              labels: input.labels,
              milestone: input.milestone,
            });

      return url ?? number.toFixed();
    });
  });

  const listed: Record<OperationName, true> = {
    "mission.start": true,
    "mission.archive": true,
    "message.send": true,
    "changes.commit": true,
    "pull-request.open": true,
  };

  expect([typeof app, typeof daemon]).toEqual(["function", "function"]);
  expect(new Set<string>(operationNames)).toEqual(new Set(Object.keys(listed)));
});
