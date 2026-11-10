import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp";
import { IconArrowUpRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUpRight";
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPlusSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusSmall";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
import { defaultDraftTitle, type Draft, type Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@chef/ui/components/input-group";
import { Kbd } from "@chef/ui/components/kbd";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { formatCompactRelativeTime, useMinuteClock } from "../../../shared/lib/relative-time";
import { groupDrafts, matches, type DraftGroup } from "../model/drafts";
import { isLaunchable, unwrittenDraftMessage, useLaunchDraft } from "../model/launch";
import { DeleteDraftDialog } from "./DeleteDraftDialog";
import { DraftEditor, type DraftEditorHandle } from "./DraftEditor";

type DraftMenuAction = {
  label: string;
  Icon: typeof IconNoteText;
  destructive?: boolean;
  separated?: boolean;
  onSelect(): void;
};

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function previewOf(draft: Draft) {
  const lines = draft.body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("```"));

  const line = lines.find((item) => !item.startsWith("#")) ?? lines[0];

  return line?.replace(/^(#{1,6}|[-*+] \[[ x]\]|[-*+]|\d+\.|>)\s+/i, "");
}

function DraftRow({
  draft,
  now,
  selected,
  improving,
  focusable,
  actions,
  onSelect,
}: {
  draft: Draft;
  now: number;
  selected: boolean;
  improving: boolean;
  focusable: boolean;
  actions: ReadonlyArray<DraftMenuAction>;
  onSelect(): void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <li>
      <ContextMenu onOpenChange={setMenuOpen}>
        <ContextMenuTrigger
          render={<button type="button" />}
          data-draft-row={draft.id}
          data-menu-open={menuOpen ? "" : undefined}
          aria-current={selected || undefined}
          tabIndex={focusable ? 0 : -1}
          onClick={onSelect}
          className="flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-muted hover:bg-muted/60 data-menu-open:bg-muted/60 motion-safe:transition-colors motion-safe:duration-150"
        >
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{draft.title}</span>
            {improving && (
              <span className="flex shrink-0 self-center text-muted-foreground">
                <span className="sr-only">AI working</span>
                <span aria-hidden="true" className="flex motion-reduce:hidden">
                  <Spinner className="size-3.5" />
                </span>
                <IconLoader aria-hidden="true" className="hidden size-3.5 motion-reduce:block" />
              </span>
            )}
            <time
              dateTime={draft.updatedAt}
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {formatCompactRelativeTime(draft.updatedAt, now)}
            </time>
          </span>
          <span className="truncate text-xs text-muted-foreground">
            {previewOf(draft) ?? "Empty draft"}
          </span>
        </ContextMenuTrigger>
        <ContextMenuContent>
          {actions.map(({ label, Icon, destructive, separated, onSelect: select }) => (
            <Fragment key={label}>
              {separated && <ContextMenuSeparator />}
              <ContextMenuItem variant={destructive ? "destructive" : "default"} onClick={select}>
                <Icon aria-hidden="true" />
                {label}
              </ContextMenuItem>
            </Fragment>
          ))}
        </ContextMenuContent>
      </ContextMenu>
    </li>
  );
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
  const list = useRef<HTMLDivElement>(null);
  const [openLaunched, setOpenLaunched] = useState<ReadonlySet<string>>(new Set());
  const shown = groups.flatMap((group) => [
    ...group.pending,
    ...(openLaunched.has(group.project.id) ? group.launched : []),
  ]);

  const focusId =
    selectedId && shown.some((draft) => draft.id === selectedId) ? selectedId : shown[0]?.id;

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && selectedId) {
      event.preventDefault();
      onEscape();

      return;
    }

    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-draft-row]") ?? []);
    const at = rows.findIndex((row) => row === document.activeElement);

    if (at === -1 || rows.length === 0) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? rows.length - 1
          : Math.min(rows.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)));

    rows[next]?.focus();
    rows[next]?.scrollIntoView({ block: "nearest" });
  }

  function toggleLaunched(projectId: string) {
    setOpenLaunched((current) => {
      const next = new Set(current);

      if (!next.delete(projectId)) next.add(projectId);

      return next;
    });
  }

  function rows(drafts: ReadonlyArray<Draft>) {
    return (
      <ul className="flex flex-col gap-px">
        {drafts.map((draft) => (
          <DraftRow
            key={draft.id}
            draft={draft}
            now={now}
            selected={draft.id === selectedId}
            improving={improving.has(draft.id)}
            focusable={draft.id === focusId}
            actions={actionsFor(draft)}
            onSelect={() => onSelect(draft)}
          />
        ))}
      </ul>
    );
  }

  return (
    <div ref={list} onKeyDown={move} className="flex flex-col gap-5">
      {groups.map((group) => {
        const open = openLaunched.has(group.project.id);

        return (
          <section key={group.project.id} aria-labelledby={`draft-group-${group.project.id}`}>
            <h2
              id={`draft-group-${group.project.id}`}
              className="mb-1 flex items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground"
            >
              <span className="truncate">{group.project.name}</span>
              <span className="tabular-nums">{group.pending.length}</span>
            </h2>
            {group.pending.length > 0 ? (
              rows(group.pending)
            ) : (
              <p className="px-2.5 py-1 text-xs text-muted-foreground">
                Every draft here has been launched.
              </p>
            )}
            {group.launched.length > 0 && (
              <div className="mt-1">
                <Button
                  variant="ghost"
                  size="xs"
                  aria-expanded={open}
                  aria-controls={`draft-launched-${group.project.id}`}
                  onClick={() => toggleLaunched(group.project.id)}
                >
                  <IconChevronDownSmall
                    aria-hidden="true"
                    className={open ? "" : "-rotate-90 rtl:rotate-90"}
                  />
                  {`Launched ${group.launched.length}`}
                </Button>
                {open && (
                  <div id={`draft-launched-${group.project.id}`}>{rows(group.launched)}</div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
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
  const trigger = (props: { onClick?(): void }): ReactElement =>
    compact ? (
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="New draft"
        disabled={busy || projects.length === 0}
        {...props}
      >
        <IconPlusSmall aria-hidden="true" />
      </Button>
    ) : (
      <Button size="sm" disabled={busy || projects.length === 0} {...props}>
        <IconPlusSmall aria-hidden="true" />
        New draft
      </Button>
    );

  if (projects.length <= 1) {
    const button = trigger({ onClick: () => projects[0] && onCreate(projects[0]) });

    return compact ? (
      <Tooltip>
        <TooltipTrigger render={button} />
        <TooltipContent>New draft</TooltipContent>
      </Tooltip>
    ) : (
      button
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger({})} />
      <DropdownMenuContent align={compact ? "end" : "center"} className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>New draft in</DropdownMenuLabel>
          {projects.map((project) => (
            <DropdownMenuItem key={project.id} onClick={() => onCreate(project)}>
              {project.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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
  const filter = useRef<HTMLInputElement>(null);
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

  useEffect(() => {
    function focusFilter(event: globalThis.KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      filter.current?.focus();
    }

    window.addEventListener("keydown", focusFilter);

    return () => window.removeEventListener("keydown", focusFilter);
  }, []);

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
      { label: "Open", Icon: IconNoteText, onSelect: () => select(draft) },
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
        Icon: IconTrashCan,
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
    <div className="flex min-h-0 flex-1">
      <section
        aria-labelledby="drafts-title"
        className={`min-h-0 w-full shrink-0 flex-col border-border/60 lg:flex lg:w-72 lg:border-e xl:w-80 ${open ? "hidden" : "flex"}`}
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 ps-4 pe-2">
          <h1 id="drafts-title" className="text-sm font-semibold">
            Drafts
          </h1>
          {newDraft(true)}
        </header>
        <div className="px-3 pb-2">
          <InputGroup>
            <InputGroupAddon>
              <IconMagnifyingGlass aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              ref={filter}
              type="search"
              aria-label="Filter drafts by title or text"
              placeholder="Filter"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  setQuery("");
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  document.querySelector<HTMLElement>("[data-draft-row][tabindex='0']")?.focus();
                }
              }}
            />
            <InputGroupAddon align="inline-end">
              <Kbd>/</Kbd>
            </InputGroupAddon>
          </InputGroup>
        </div>
        {error && (
          <p role="alert" className="px-4 pb-2 text-xs text-destructive">
            {`Couldn’t create the draft. ${error}`}
          </p>
        )}
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-1.5 pt-2 pb-6">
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
                <p className="px-2.5 py-1 text-sm text-pretty text-muted-foreground">
                  {total === 0 ? "No drafts yet." : `Nothing matches “${query.trim()}”.`}
                </p>
              )
            )}
          </div>
        </ScrollArea>
      </section>

      <section
        aria-label="Draft editor"
        className={`min-w-0 flex-1 flex-col ${open ? "flex" : "hidden lg:flex"}`}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || isTyping(event.target) || event.defaultPrevented) return;
          event.preventDefault();
          close();
        }}
      >
        {open ? (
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
            <div className="flex flex-1 items-center justify-center p-8">
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IconNoteText />
                  </EmptyMedia>
                  <EmptyTitle>
                    {projects.length === 0
                      ? "Add a project first"
                      : total === 0
                        ? "Write down your first feature idea"
                        : "Pick a draft to keep writing"}
                  </EmptyTitle>
                  <EmptyDescription>
                    {projects.length === 0
                      ? "Each draft belongs to a project, so its agent knows which code to work in."
                      : "Shape the spec in markdown, polish it with AI, then launch an agent on it when it’s ready."}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  {projects.length === 0 ? (
                    <Button variant="outline" size="sm" render={<Link to="/settings/projects" />}>
                      Open projects
                    </Button>
                  ) : (
                    newDraft(false)
                  )}
                </EmptyContent>
              </Empty>
            </div>
          )
        )}
      </section>

      {deleteTarget && (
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
      )}
    </div>
  );
}
