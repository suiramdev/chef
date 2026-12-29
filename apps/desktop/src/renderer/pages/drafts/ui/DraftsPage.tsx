import { groupDrafts, matches, type DraftGroup } from "@chef/client-runtime/drafts";
import { defaultDraftTitle, type Draft, type Project } from "@chef/domain";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconNote } from "@pixilui/icons/react/note";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { isLaunchable, unwrittenDraftMessage, useLaunchDraft } from "../model/launch";
import { DeleteDraftDialog } from "./DeleteDraftDialog";
import { DraftEditor, type DraftEditorHandle } from "./DraftEditor";
import {
  DraftActionView,
  DraftGroupsView,
  DraftGroupView,
  DraftRowsView,
  DraftRowView,
  DraftsListView,
  DraftsNoteView,
  DraftsPageView,
  NewDraftButtonView,
  NoDraftOpenView,
  ProjectOptionView,
} from "./DraftsPageView";

type DraftMenuAction = {
  label: string;
  Icon: typeof IconNote;
  destructive?: boolean;
  separated?: boolean;
  onSelect(): void;
};

function previewOf(draft: Draft) {
  const lines = draft.body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("```"));

  const line = lines.find((item) => !item.startsWith("#")) ?? lines[0];

  return line?.replace(/^(#{1,6}|[-*+] \[[ x]\]|[-*+]|\d+\.|>)\s+/i, "");
}

function DraftGroups({
  groups,
  now,
  selectedId,
  improving,
  actionsFor,
  onSelect,
  onEscape,
}: {
  groups: ReadonlyArray<DraftGroup>;
  now: number;
  selectedId: string | null;
  improving: ReadonlySet<string>;
  actionsFor(draft: Draft): ReadonlyArray<DraftMenuAction>;
  onSelect(draft: Draft): void;
  onEscape(): void;
}) {
  const [openLaunched, setOpenLaunched] = useState<ReadonlySet<string>>(new Set());
  const shown = groups.flatMap((group) => [
    ...group.pending,
    ...(openLaunched.has(group.project.id) ? group.launched : []),
  ]);

  const focusId =
    selectedId && shown.some((draft) => draft.id === selectedId) ? selectedId : shown[0]?.id;

  function toggleLaunched(projectId: string) {
    setOpenLaunched((current) => {
      const next = new Set(current);

      if (!next.delete(projectId)) next.add(projectId);

      return next;
    });
  }

  function rows(drafts: ReadonlyArray<Draft>) {
    return (
      <DraftRowsView>
        {drafts.map((draft) => (
          <DraftRowView
            key={draft.id}
            draftId={draft.id}
            title={draft.title}
            preview={previewOf(draft)}
            updated={draft.updatedAt}
            now={now}
            selected={draft.id === selectedId}
            improving={improving.has(draft.id)}
            focusable={draft.id === focusId}
            actions={actionsFor(draft).map(
              ({ label, Icon, destructive, separated, onSelect: select }) => (
                <DraftActionView
                  key={label}
                  label={label}
                  icon={<Icon aria-hidden="true" />}
                  destructive={destructive}
                  separated={separated}
                  onSelect={select}
                />
              ),
            )}
            onSelect={() => onSelect(draft)}
          />
        ))}
      </DraftRowsView>
    );
  }

  return (
    <DraftGroupsView onEscape={selectedId ? onEscape : undefined}>
      {groups.map(({ project, pending, launched }) => {
        const open = openLaunched.has(project.id);

        return (
          <DraftGroupView
            key={project.id}
            projectId={project.id}
            name={project.name}
            pending={pending.length}
            launched={launched.length}
            open={open}
            launchedRows={open && rows(launched)}
            onToggle={() => toggleLaunched(project.id)}
          >
            {rows(pending)}
          </DraftGroupView>
        );
      })}
    </DraftGroupsView>
  );
}

function NewDraftButton({
  projects,
  busy,
  compact,
  onCreate,
}: {
  projects: ReadonlyArray<Project>;
  busy: boolean;
  compact: boolean;
  onCreate(project: Project): void;
}) {
  return (
    <NewDraftButtonView
      compact={compact}
      disabled={busy || projects.length === 0}
      onCreate={() => projects[0] && onCreate(projects[0])}
      projectOptions={
        projects.length > 1 &&
        projects.map((project) => (
          <ProjectOptionView
            key={project.id}
            name={project.name}
            onSelect={() => onCreate(project)}
          />
        ))
      }
    />
  );
}

export function DraftsPage() {
  const { view } = useDesktopState();
  const navigate = useNavigate();
  const launchDraft = useLaunchDraft();
  const now = useMinuteClock();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editor = useRef<DraftEditorHandle>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const projects = snapshot?.projects.filter((project) => project.archivedAt === null) ?? [];
  const drafts = snapshot?.drafts ?? [];

  const improving = new Set(
    snapshot?.draftAssists.flatMap((assist) =>
      assist.status === "working" ? [assist.draftId] : [],
    ),
  );

  const visible = query.trim() ? drafts.filter((draft) => matches(draft, query.trim())) : drafts;
  const groups = groupDrafts(visible, projects);
  const selected = drafts.find((draft) => draft.id === selectedId);
  const selectedProject = projects.find((project) => project.id === selected?.projectId);
  const total = groupDrafts(drafts, projects).reduce(
    (sum, group) => sum + group.pending.length + group.launched.length,
    0,
  );

  const open = selected !== undefined && selectedProject !== undefined;

  function select(draft: Draft) {
    setSelectedId(draft.id);
    requestAnimationFrame(() => {
      if (window.matchMedia("(min-width: 64rem)").matches) return;
      detailHeading.current?.focus();
    });
  }

  function close() {
    const id = selectedId;
    setSelectedId(null);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-draft-row="${CSS.escape(id ?? "")}"]`)?.focus(),
    );
  }

  function launch(draft: Draft) {
    if (open && draft.id === selected.id && editor.current) {
      editor.current.launch();

      return;
    }

    if (!isLaunchable(draft.body)) {
      select(draft);
      toast.error(unwrittenDraftMessage);

      return;
    }

    launchDraft(draft).catch(() => toast.error("Couldn't launch the draft."));
  }

  function actionsFor(draft: Draft): ReadonlyArray<DraftMenuAction> {
    const missionId = draft.launchedMissionId;
    const hasMission =
      missionId !== null && snapshot?.missions.some((mission) => mission.id === missionId);

    return [
      { label: "Open", Icon: IconNote, onSelect: () => select(draft) },
      { label: "Launch", Icon: IconArrowUp, onSelect: () => launch(draft) },
      ...(hasMission
        ? [
            {
              label: "Open mission",
              Icon: IconArrowUpRight,
              onSelect: () => void navigate({ to: "/missions/$missionId", params: { missionId } }),
            },
          ]
        : []),
      {
        label: "Delete",
        Icon: IconDelete,
        destructive: true,
        separated: true,
        onSelect: () => {
          setDeleteTarget(draft);
          setConfirmDelete(true);
        },
      },
    ];
  }

  async function create(project: Project) {
    setCreating(true);
    setError(undefined);

    try {
      const { draftId } = await desktop.createDraft({
        type: "create-draft",
        projectId: project.id,
        title: defaultDraftTitle,
        body: "",
      });

      setQuery("");
      setSelectedId(draftId);
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setCreating(false);
    }
  }

  const newDraft = (compact: boolean) => (
    <NewDraftButton projects={projects} busy={creating} compact={compact} onCreate={create} />
  );

  return (
    <DraftsPageView
      open={open}
      onClose={close}
      list={
        <DraftsListView
          open={open}
          newDraft={newDraft(true)}
          query={query}
          error={error}
          onQueryChange={setQuery}
        >
          {groups.length > 0 ? (
            <DraftGroups
              groups={groups}
              now={now}
              selectedId={open ? selectedId : null}
              improving={improving}
              actionsFor={actionsFor}
              onSelect={select}
              onEscape={close}
            />
          ) : (
            view.status === "ready" && (
              <DraftsNoteView query={total === 0 ? undefined : query.trim()} />
            )
          )}
        </DraftsListView>
      }
      editor={
        open ? (
          <DraftEditor
            ref={editor}
            key={selected.id}
            draft={selected}
            project={selectedProject}
            now={now}
            headingRef={detailHeading}
            onClose={close}
            onDeleted={() => setSelectedId(null)}
          />
        ) : (
          view.status === "ready" && (
            <NoDraftOpenView
              reason={
                projects.length === 0 ? "no-projects" : total === 0 ? "no-drafts" : "none-open"
              }
              newDraft={newDraft(false)}
            />
          )
        )
      }
      dialog={
        deleteTarget && (
          <DeleteDraftDialog
            draft={deleteTarget}
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            onDeleting={() => {
              if (deleteTarget.id === selectedId) editor.current?.discard();
            }}
            onDeleted={() =>
              setSelectedId((current) => (current === deleteTarget.id ? null : current))
            }
          />
        )
      }
    />
  );
}
