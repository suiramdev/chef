import { plural } from "@chef/client-runtime/plural";
import { isMissionUnread, type Bot, type Mission, type Project } from "@chef/domain";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  createContext,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { toast } from "sonner";

import {
  busyMissionIds,
  desktop,
  type DesktopState,
  serverOf,
  useDesktopState,
  userMessage,
} from "../shared/api";
import { usePendingMissionDeletionsStore } from "../shared/model";
import { MissionsHandOffContextMenu } from "../widgets/mission-actions";
import { listedServers } from "./ServerScope";
import { type BulkAction, useSidebarSelectionStore } from "./sidebar-selection";
import {
  BulkConfirmationView,
  SelectionMenuItemsView,
  SidebarSelectionView,
} from "./SidebarSelectionView";

const keyAttribute = "data-selection-key";

type Selection = {
  missions: ReadonlyArray<Mission>;
  archived: ReadonlyArray<Mission>;
  projects: ReadonlyArray<Project>;
  agents: ReadonlyArray<Bot>;
  unread: boolean;
  busy: boolean;
  handOffBots: ReadonlyArray<Bot>;
};

const AllServersContext = createContext<DesktopState | null>(null);

function useSelected(targets: ReadonlySet<string>): Selection {
  const state = useContext(AllServersContext);

  if (!state) throw new Error("The sidebar selection is unavailable outside the sidebar");

  const snapshots = [
    ...(state.view.status === "ready" ? [state.view.snapshot] : []),
    ...listedServers(state.servers).flatMap((server) => (server.snapshot ? [server.snapshot] : [])),
  ];

  const all = snapshots.flatMap((snapshot) => snapshot.missions);
  const missions = all.filter(
    (mission) => mission.archivedAt === null && targets.has(`mission:${mission.id}`),
  );

  const archived = all.filter(
    (mission) => mission.archivedAt !== null && targets.has(`archived:${mission.id}`),
  );

  const threads = snapshots.flatMap((snapshot) => snapshot.threads);
  const busy = busyMissionIds(snapshots);
  const servers = new Set(missions.map((mission) => serverOf(mission.id)));
  const owning = snapshots.find((snapshot) =>
    snapshot.missions.some((mission) => mission.id === missions[0]?.id),
  );

  return {
    missions,
    archived,
    projects: snapshots.flatMap((snapshot) =>
      snapshot.projects.filter((project) => targets.has(`project:${project.id}`)),
    ),
    agents: snapshots.flatMap((snapshot) =>
      snapshot.bots.filter((bot) => targets.has(`agent:${bot.id}`)),
    ),
    unread: missions.some((mission) => isMissionUnread(mission, threads)),
    busy: [...missions, ...archived].some((mission) => busy.has(mission.id)),
    handOffBots: servers.size === 1 && owning ? owning.bots : [],
  };
}

function counted(groups: { missions?: number; projects?: number; agents?: number }) {
  const { missions = 0, projects = 0, agents = 0 } = groups;
  const total = missions + projects + agents;

  if (total === missions) return plural(total, "mission");
  if (total === projects) return plural(total, "project");
  if (total === agents) return plural(total, "agent");

  return plural(total, "item");
}

async function runInOrder<Item extends { readonly name: string }>(
  items: ReadonlyArray<Item>,
  verb: string,
  noun: string,
  run: (item: Item) => Promise<void>,
): Promise<ReadonlyArray<Item>> {
  const done: Item[] = [];
  const failures: string[] = [];

  for (const item of items)
    try {
      await run(item);
      done.push(item);
    } catch (failure) {
      failures.push(`${item.name}: ${userMessage(failure)}`);
    }

  if (failures.length > 0)
    toast.error(`Couldn’t ${verb} ${failures.length} of ${plural(items.length, noun)}`, {
      description: failures.join("\n"),
    });

  return done;
}

const setMissionsArchived = (missions: ReadonlyArray<Mission>, archived: boolean) =>
  runInOrder(missions, archived ? "archive" : "unarchive", "mission", async (mission) => {
    await desktop.request({ type: "set-mission-archived", missionId: mission.id, archived });
  });

const setProjectsArchived = (projects: ReadonlyArray<Project>, archived: boolean) =>
  runInOrder(projects, archived ? "archive" : "restore", "project", async (project) => {
    await desktop.request({ type: "set-project-archived", projectId: project.id, archived });
  });

const markMissions = (missions: ReadonlyArray<Mission>, read: boolean) =>
  runInOrder(missions, `mark as ${read ? "read" : "unread"}`, "mission", async (mission) => {
    await desktop.navigate({ type: "set-mission-read", missionId: mission.id, read });
  });

async function unarchive(missions: ReadonlyArray<Mission>) {
  const done = await setMissionsArchived(missions, false);

  if (done.length > 0) toast.success(`${plural(done.length, "mission")} unarchived`);
}

export function SelectionMenuItems() {
  const targets = useSidebarSelectionStore((state) => state.menuTargets);
  const { confirm, restart } = useSidebarSelectionStore.getState();
  const { missions, archived, projects, agents, unread, handOffBots } = useSelected(targets);
  const total = missions.length + archived.length + projects.length + agents.length;
  const archivable = missions.length + projects.length;
  const deletable = missions.length + archived.length + agents.length;

  return (
    <SelectionMenuItemsView
      total={total}
      missions={missions.length}
      archived={archived.length}
      unread={unread}
      handOff={
        <MissionsHandOffContextMenu
          missions={missions}
          bots={handOffBots}
          label={`Hand off ${plural(missions.length, "mission")}`}
        />
      }
      archiveLabel={
        archivable > 0
          ? counted({ missions: missions.length, projects: projects.length })
          : undefined
      }
      deleteLabel={
        deletable > 0
          ? counted({ missions: missions.length + archived.length, agents: agents.length })
          : undefined
      }
      separated={total > agents.length}
      onMark={() => void markMissions(missions, unread)}
      onUnarchive={() => {
        restart(null);
        void unarchive(archived);
      }}
      onArchive={() => confirm("archive", targets)}
      onDelete={() => confirm("delete", targets)}
    />
  );
}

function archiveDescription({ missions, projects, busy }: Selection) {
  return [
    missions.length > 0 &&
      "Missions become read-only and move to Archived, at the bottom of the sidebar.",
    missions.some((mission) => mission.mode === "worktree") && "Their worktrees stay on disk.",
    projects.length > 0 &&
      "Projects and all their missions are hidden from the sidebar and from new missions. Restore them anytime from Settings → Projects.",
    busy ? "Running agents keep working." : "Nothing is deleted.",
  ]
    .filter(Boolean)
    .join(" ");
}

function deleteDescription({ missions, archived, agents, busy }: Selection) {
  const deleted = [...missions, ...archived];
  const worktrees = deleted.reduce(
    (count, mission) => count + (mission.mode === "worktree" ? mission.workspaces.length : 0),
    0,
  );

  return [
    deleted.length > 0 &&
      `Deletes the conversations of ${plural(deleted.length, "mission")}${
        worktrees > 0
          ? ` and any uncommitted changes in the ${plural(worktrees, "worktree")} Chef created`
          : ""
      }. Branches and your repository checkouts stay on disk.`,
    agents.length > 0 &&
      `Deletes ${plural(agents.length, "agent")} and your chats with them. Their replies stay in your missions.`,
    busy && "Running agents and terminals in these missions will be stopped.",
    "This can’t be undone.",
  ]
    .filter(Boolean)
    .join(" ");
}

function BulkConfirmation({
  action,
  targets,
}: {
  action: BulkAction;
  targets: ReadonlySet<string>;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const current = useSelected(targets);
  const [selection] = useState(current);
  const { missions, archived, projects, agents } = selection;
  const { closeConfirmation, restart } = useSidebarSelectionStore.getState();
  const archiving = action === "archive";
  const label = archiving
    ? counted({ missions: missions.length, projects: projects.length })
    : counted({ missions: missions.length + archived.length, agents: agents.length });

  const names = (
    archiving ? [...missions, ...projects] : [...missions, ...archived, ...agents]
  ).map((item) => item.name);

  const showing = (listed: ReadonlyArray<Mission>) =>
    listed.some((mission) =>
      router.matchRoute({ to: "/missions/$missionId", params: { missionId: mission.id } }),
    );

  async function archive() {
    const doneMissions = await setMissionsArchived(missions, true);
    const doneProjects = await setProjectsArchived(projects, true);

    if (doneMissions.length + doneProjects.length === 0) return;

    async function undo() {
      await setProjectsArchived(doneProjects, false);
      await setMissionsArchived(doneMissions, false);
    }

    toast.success(
      `${counted({ missions: doneMissions.length, projects: doneProjects.length })} archived`,
      { action: { label: "Undo", onClick: () => void undo() } },
    );

    if (showing(doneMissions)) await navigate({ to: "/" });
  }

  async function remove() {
    const deleting = [...missions, ...archived];
    const token = usePendingMissionDeletionsStore
      .getState()
      .beginDeletion(deleting.map((mission) => mission.id));

    if (showing(deleting)) void navigate({ to: "/" });

    const doneMissions = await runInOrder(deleting, "delete", "mission", async (mission) => {
      try {
        await desktop.request({ type: "delete-mission", missionId: mission.id });
      } catch (failure) {
        usePendingMissionDeletionsStore.getState().revertDeletion([mission.id], token);

        throw failure;
      }
    });

    const doneAgents = await runInOrder(agents, "delete", "agent", async (agent) => {
      await desktop.changeBot({ type: "delete-bot", botId: agent.id });
    });

    if (doneMissions.length + doneAgents.length > 0)
      toast.success(
        `${counted({ missions: doneMissions.length, agents: doneAgents.length })} deleted`,
      );
  }

  return (
    <BulkConfirmationView
      action={action}
      label={label}
      description={archiving ? archiveDescription(selection) : deleteDescription(selection)}
      onConfirm={() => {
        closeConfirmation();
        restart(null);
        void (archiving ? archive() : remove());
      }}
    >
      {names.map((name, index) => (
        <li key={`${index}:${name}`} className="truncate">
          {name}
        </li>
      ))}
    </BulkConfirmationView>
  );
}

function rowKey(event: MouseEvent<HTMLElement>): string | null {
  return event.target instanceof Element
    ? (event.target.closest(`[${keyAttribute}]`)?.getAttribute(keyAttribute) ?? null)
    : null;
}

function listedKeys(sidebar: HTMLElement): ReadonlyArray<string> {
  return [...sidebar.querySelectorAll(`[${keyAttribute}]`)].flatMap((row) => {
    const key = row.checkVisibility() ? row.getAttribute(keyAttribute) : null;

    return key === null ? [] : [key];
  });
}

const inSidebar = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) =>
  event.target instanceof Node && event.currentTarget.contains(event.target);

const menuOpen = () => document.querySelector('[role="menu"]') !== null;

export function SidebarSelection({ children }: { children: ReactNode }) {
  const state = useDesktopState();
  const count = useSidebarSelectionStore((store) => store.selected.size);
  const confirming = useSidebarSelectionStore((store) => store.confirming);
  const confirmation = useSidebarSelectionStore((store) => store.confirmation);
  const { extend, restart, openMenu, closeConfirmation } = useSidebarSelectionStore.getState();

  useEffect(
    () => () => {
      restart(null);
      closeConfirmation();
    },
    [restart, closeConfirmation],
  );

  function click(event: MouseEvent<HTMLElement>) {
    if (!inSidebar(event)) return;
    const key = rowKey(event);

    if (!event.shiftKey) {
      restart(key);

      return;
    }

    if (key === null) return;
    event.preventDefault();
    event.stopPropagation();
    extend(key, listedKeys(event.currentTarget));
  }

  return (
    <AllServersContext.Provider value={state}>
      <SidebarSelectionView
        count={count}
        confirming={confirming}
        confirmation={
          <BulkConfirmation action={confirmation.action} targets={confirmation.targets} />
        }
        onClickCapture={click}
        onContextMenuCapture={(event) => {
          if (inSidebar(event)) openMenu(rowKey(event), listedKeys(event.currentTarget));
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && inSidebar(event) && !menuOpen()) restart(null);
        }}
        onCancel={closeConfirmation}
      >
        {children}
      </SidebarSelectionView>
    </AllServersContext.Provider>
  );
}
