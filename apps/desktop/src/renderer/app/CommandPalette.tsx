import { unnamedAgent } from "@chef/client-runtime/mentions";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { type Author, botAvatar, type Mission } from "@chef/domain";
import { useKeyboardShortcut } from "@chef/ui/components/kbd";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconHome } from "@pixilui/icons/react/home";
import { IconNote } from "@pixilui/icons/react/note";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useRef, useState } from "react";

import { ArchiveMissionDialog } from "../features/archive-mission";
import { settingsItems } from "../pages/settings";
import { listedServers, useDesktopState } from "../shared/api";
import { PluginPartIcon, usePluginHost } from "../shared/plugins";
import { AgentAvatar } from "../shared/ui/agent-avatar";
import { RenameMissionDialog } from "../widgets/mission-actions";
import { matchingEntries, type PaletteEntry, useCommandPaletteStore } from "./command-palette";
import {
  CommandPaletteGroupView,
  CommandPaletteItemView,
  CommandPaletteMatchView,
  CommandPaletteMessageView,
  CommandPaletteSearchView,
  CommandPaletteStatusView,
  CommandPaletteView,
} from "./CommandPaletteView";
import { type FoundMessage, type MessageSearch, useMessageSearch } from "./message-search";
import { InServer } from "./ServerScope";

type MissionDialog = "rename" | "archive";

type MissionDialogRequest = { missionId: string; kind: MissionDialog };

type PaletteItem = PaletteEntry & { icon: ReactNode; run(): void };

type PaletteGroup = { heading: string; items: ReadonlyArray<PaletteItem> };

function useMissions(): ReadonlyArray<Mission> {
  const { view, servers } = useDesktopState();

  return [
    ...(view.status === "ready" ? view.snapshot.missions : []),
    ...listedServers(servers).flatMap((server) => server.snapshot?.missions ?? []),
  ];
}

function useCurrentMission(): Mission | undefined {
  const pathname = useLocation({ select: (location) => location.pathname });

  return useMissions().find((mission) => pathname === `/missions/${mission.id}`);
}

const modalOpen = () =>
  document.querySelector(
    "[data-slot='dialog-overlay'], [data-slot='alert-dialog-overlay'], [data-slot='sheet-overlay']",
  ) !== null;

type Caret = { field: HTMLElement; range: Range };

function readCaret(): Caret | null {
  const field = document.activeElement;
  const selection = getSelection();

  return field instanceof HTMLElement && field.isContentEditable && selection?.rangeCount
    ? { field, range: selection.getRangeAt(0).cloneRange() }
    : null;
}

function restoreCaret({ field, range }: Caret) {
  field.focus({ preventScroll: true });
  const selection = getSelection();

  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function CommandPalette() {
  const caret = useRef<Caret | null>(null);
  const open = useCommandPaletteStore((state) => state.open);
  const mission = useCurrentMission();
  const [dialog, setDialog] = useState<MissionDialogRequest | null>(null);
  const dialogAfterClose = useRef<MissionDialogRequest | null>(null);
  const { show, close } = useCommandPaletteStore.getState();

  useKeyboardShortcut("mod+k", ({ target }) => {
    if (open) close();
    else if (!(target instanceof Element && target.closest(".xterm")) && !modalOpen()) {
      caret.current = readCaret();
      show();
    }
  });

  const dialogProps = (kind: MissionDialog) => ({
    open: dialog?.kind === kind && dialog.missionId === mission?.id,
    onOpenChange: (next: boolean) => {
      if (!next) setDialog(null);
    },
  });

  return (
    <>
      <CommandPaletteView
        open={open}
        onOpenChange={(next) => (next ? show() : close())}
        onOpenChangeComplete={(opened) => {
          if (!opened && dialogAfterClose.current) setDialog(dialogAfterClose.current);
          dialogAfterClose.current = null;
        }}
        finalFocus={() => {
          const origin = caret.current;

          caret.current = null;

          if (!origin?.field.isConnected) return true;
          restoreCaret(origin);

          return false;
        }}
      >
        <PaletteContent
          onNavigate={() => {
            caret.current = null;
            close();
          }}
          onMissionDialog={(request) => {
            dialogAfterClose.current = request;
            close();
          }}
        />
      </CommandPaletteView>
      {mission && (
        <InServer id={mission.id}>
          <RenameMissionDialog mission={mission} {...dialogProps("rename")} />
          <ArchiveMissionDialog mission={mission} {...dialogProps("archive")} />
        </InServer>
      )}
    </>
  );
}

function PaletteContent({
  onNavigate,
  onMissionDialog,
}: {
  onNavigate(): void;
  onMissionDialog(request: MissionDialogRequest): void;
}) {
  const [query, setQuery] = useState("");
  const groups = usePaletteGroups(onNavigate, onMissionDialog);
  const search = useMessageSearch(query);
  const [thisMission, missions] = groups;
  const suggested = [thisMission, missions].filter((group) => group.items.length > 0);
  const listed = query.trim() || suggested.length === 0 ? groups : suggested;

  return (
    <CommandPaletteSearchView query={query} empty={search === null} onQueryChange={setQuery}>
      {listed.map(({ heading, items }) => {
        const matches = matchingEntries(items, query);

        return (
          matches.length > 0 && (
            <CommandPaletteGroupView key={heading} heading={heading}>
              {matches.map((item) => (
                <CommandPaletteItemView
                  key={item.id}
                  value={item.id}
                  label={item.label}
                  detail={item.detail}
                  icon={item.icon}
                  onSelect={item.run}
                />
              ))}
            </CommandPaletteGroupView>
          )
        );
      })}
      {search && <MessageMatches search={search} onNavigate={onNavigate} />}
    </CommandPaletteSearchView>
  );
}

const authorName = (author: Author) => {
  if (author.type === "bot") return author.name;
  if (author.type === "person") return author.name ?? "You";

  return author.type === "chef" ? "Chef" : unnamedAgent;
};

function MessageMatches({
  search: { messages, searching, indexing, failures },
  onNavigate,
}: {
  search: MessageSearch;
  onNavigate(): void;
}) {
  const navigate = useNavigate();

  const open = ({ missionId, botId, messageId }: FoundMessage) => {
    const state = { soughtMessageId: messageId };

    onNavigate();

    if (missionId !== null)
      void navigate({ to: "/missions/$missionId", params: { missionId }, state });
    else if (botId !== null)
      void navigate({ to: "/agents/$agentId", params: { agentId: botId }, state });
  };

  return (
    <CommandPaletteGroupView heading="Messages">
      {messages.map((message) => (
        <CommandPaletteMessageView
          key={`${message.missionId ?? message.botId}:${message.messageId}`}
          value={`message:${message.missionId ?? message.botId}:${message.messageId}`}
          excerpt={message.excerpt.map((part, index) =>
            part.match ? (
              <CommandPaletteMatchView key={index}>{part.text}</CommandPaletteMatchView>
            ) : (
              part.text
            ),
          )}
          author={authorName(message.author)}
          sentAt={{
            label: formatCompactRelativeTime(message.createdAt, Date.now()),
            timestamp: message.createdAt,
          }}
          place={[message.name, message.projectName, message.serverName]
            .filter(Boolean)
            .join(" · ")}
          archived={message.archived}
          icon={<IconChat aria-hidden="true" />}
          onSelect={() => open(message)}
        />
      ))}
      {searching && <CommandPaletteStatusView>Searching messages…</CommandPaletteStatusView>}
      {!searching && messages.length === 0 && failures.length === 0 && (
        <CommandPaletteStatusView>No messages match</CommandPaletteStatusView>
      )}
      {indexing && (
        <CommandPaletteStatusView>
          Older messages are still being indexed, so some may be missing.
        </CommandPaletteStatusView>
      )}
      {failures.map((failure) => (
        <CommandPaletteStatusView key={failure}>{failure}</CommandPaletteStatusView>
      ))}
    </CommandPaletteGroupView>
  );
}

function usePaletteGroups(
  onNavigate: () => void,
  onMissionDialog: (request: MissionDialogRequest) => void,
): readonly [PaletteGroup, PaletteGroup, ...PaletteGroup[]] {
  const { view, servers } = useDesktopState();
  const { pages } = usePluginHost((state) => state.additions);
  const navigateTo = useNavigate();
  const navigate: typeof navigateTo = (options) => {
    onNavigate();

    return navigateTo(options);
  };

  const current = useCurrentMission();
  const allMissions = useMissions();
  const localProjects =
    view.status === "ready"
      ? view.snapshot.projects.filter((project) => project.archivedAt === null)
      : [];

  const agents =
    view.status === "ready" ? view.snapshot.bots.filter((bot) => bot.archivedAt === null) : [];

  const places = new Map<string, string>([
    ...localProjects.map((project) => [project.id, project.name] as const),
    ...listedServers(servers).flatMap(({ info, snapshot }) =>
      (snapshot?.projects ?? []).flatMap((project) =>
        project.archivedAt === null
          ? [[project.id, `${project.name} · ${info.name}`] as const]
          : [],
      ),
    ),
  ]);

  const missions = allMissions
    .filter(
      (mission) =>
        mission.archivedAt === null &&
        (mission.projectId === null || places.has(mission.projectId)),
    )
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt));

  const startMission = (projectId?: string) =>
    void navigate({
      to: "/",
      search: projectId === undefined ? {} : { projectId },
      state: { newMissionDraft: crypto.randomUUID() },
    });

  return [
    {
      heading: "This mission",
      items:
        current?.archivedAt === null
          ? [
              {
                id: "mission-action:rename",
                label: "Rename",
                keywords: "mission",
                icon: <IconEdit aria-hidden="true" />,
                run: () => onMissionDialog({ missionId: current.id, kind: "rename" }),
              },
              {
                id: "mission-action:archive",
                label: "Archive",
                keywords: "mission",
                icon: <IconArchive aria-hidden="true" />,
                run: () => onMissionDialog({ missionId: current.id, kind: "archive" }),
              },
            ]
          : [],
    },
    {
      heading: "Missions",
      items: missions.map((mission) => ({
        id: `mission:${mission.id}`,
        label: mission.name,
        detail: mission.projectId === null ? "No project" : places.get(mission.projectId),
        icon: <IconChat aria-hidden="true" />,
        run: () => void navigate({ to: "/missions/$missionId", params: { missionId: mission.id } }),
      })),
    },
    {
      heading: "Agents",
      items: agents.map((agent) => ({
        id: `agent:${agent.id}`,
        label: agent.name,
        detail: agent.title,
        icon: <AgentAvatar avatar={botAvatar(agent)} className="size-4 shrink-0" />,
        run: () => void navigate({ to: "/agents/$agentId", params: { agentId: agent.id } }),
      })),
    },
    {
      heading: "Pages",
      items: [
        {
          id: "page:home",
          label: "Home",
          icon: <IconHome aria-hidden="true" />,
          run: () => void navigate({ to: "/" }),
        },
        {
          id: "page:contributions",
          label: "Contributions",
          keywords: "pull requests merge requests issues",
          icon: <IconPullRequest aria-hidden="true" />,
          run: () => void navigate({ to: "/contributions" }),
        },
        {
          id: "page:drafts",
          label: "Drafts",
          icon: <IconNote aria-hidden="true" />,
          run: () => void navigate({ to: "/drafts" }),
        },
        ...pages
          .filter((page) => page.path === "/analytics")
          .map((page) => ({
            id: "page:analytics",
            label: page.title,
            icon: <PluginPartIcon part={page} />,
            run: () => void navigate({ to: page.path }),
          })),
        ...settingsItems.map((item) => ({
          id: `page:${item.to}`,
          label: item.label,
          detail: "Settings",
          icon: <item.icon aria-hidden="true" />,
          run: () => void navigate({ to: item.to }),
        })),
      ],
    },
    {
      heading: "Actions",
      items: [
        {
          id: "action:new-mission",
          label: "New mission",
          icon: <IconAdd aria-hidden="true" />,
          run: () => startMission(),
        },
        ...localProjects.map((project) => ({
          id: `action:new-mission:${project.id}`,
          label: `New mission in ${project.name}`,
          icon: <IconAdd aria-hidden="true" />,
          run: () => startMission(project.id),
        })),
      ],
    },
  ];
}
