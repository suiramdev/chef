import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPlusSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusSmall";
import { defaultDraftTitle, type Draft, type Project } from "@chef/domain";
import { Alert, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { formatCompactRelativeTime, useMinuteClock } from "../../../shared/lib/relative-time";
import { groupDrafts, matches, type DraftGroup } from "../model/drafts";
import { DraftEditor } from "./DraftEditor";

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function DraftRow({
  draft,
  now,
  selected,
  focusable,
  onSelect,
}: {
  draft: Draft;
  now: number;
  selected: boolean;
  focusable: boolean;
  onSelect(): void;
}) {
  const preview = draft.body
    .split("\n")
    .map((line) => line.replace(/^\s*(#{1,6}|[-*+]|\d+\.|>|- \[[ x]\])\s+/i, "").trim())
    .find((line) => line !== "" && !line.startsWith("```"));

  return (
    <li>
      <button
        type="button"
        data-draft-row={draft.id}
        aria-current={selected || undefined}
        tabIndex={focusable ? 0 : -1}
        onClick={onSelect}
        className="flex w-full flex-col gap-1 rounded-lg px-3 py-2.5 text-start outline-none focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:bg-muted"
      >
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{draft.title}</span>
          <time
            dateTime={draft.updatedAt}
            className="shrink-0 text-xs text-muted-foreground tabular-nums"
          >
            {formatCompactRelativeTime(draft.updatedAt, now)}
          </time>
        </span>
        <span className="truncate text-xs text-muted-foreground">{preview ?? "Empty draft"}</span>
      </button>
    </li>
  );
}

function DraftGroups({
  groups,
  now,
  selectedId,
  onSelect,
  onEscape,
}: {
  groups: ReadonlyArray<DraftGroup>;
  now: number;
  selectedId: string | null;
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
      <ul className="flex flex-col">
        {drafts.map((draft) => (
          <DraftRow
            key={draft.id}
            draft={draft}
            now={now}
            selected={draft.id === selectedId}
            focusable={draft.id === focusId}
            onSelect={() => onSelect(draft)}
          />
        ))}
      </ul>
    );
  }

  return (
    <div ref={list} onKeyDown={move} className="flex flex-col gap-6">
      {groups.map((group) => {
        const open = openLaunched.has(group.project.id);

        return (
          <section key={group.project.id} aria-labelledby={`draft-group-${group.project.id}`}>
            <h2
              id={`draft-group-${group.project.id}`}
              className="mb-1 flex items-center gap-1.5 px-3 text-xs font-medium text-muted-foreground"
            >
              {group.project.name}
              <span className="tabular-nums">{group.pending.length}</span>
            </h2>
            {group.pending.length > 0 ? (
              rows(group.pending)
            ) : (
              <p className="px-3 py-1.5 text-xs text-muted-foreground">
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
  onCreate,
}: {
  projects: ReadonlyArray<Project>;
  busy: boolean;
  onCreate(project: Project): void;
}) {
  if (projects.length <= 1)
    return (
      <Button
        size="sm"
        disabled={busy || projects.length === 0}
        onClick={() => projects[0] && onCreate(projects[0])}
      >
        <IconPlusSmall aria-hidden="true" />
        New draft
      </Button>
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button size="sm" disabled={busy}>
            <IconPlusSmall aria-hidden="true" />
            New draft
            <IconChevronDownSmall aria-hidden="true" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-52">
        {projects.map((project) => (
          <DropdownMenuItem key={project.id} onClick={() => onCreate(project)}>
            {project.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DraftsPage() {
  const { view } = useDesktopState();
  const now = useMinuteClock();
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const filter = useRef<HTMLInputElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const projects = snapshot?.projects.filter((project) => project.archivedAt === null) ?? [];
  const drafts = snapshot?.drafts ?? [];
  const visible = query.trim() ? drafts.filter((draft) => matches(draft, query.trim())) : drafts;
  const groups = groupDrafts(visible, projects);
  const selected = drafts.find((draft) => draft.id === selectedId);
  const selectedProject = projects.find((project) => project.id === selected?.projectId);
  const total = groupDrafts(drafts, projects).reduce(
    (sum, group) => sum + group.pending.length + group.launched.length,
    0,
  );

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

  return (
    <div className="flex min-h-0 flex-1">
      <section
        aria-labelledby="drafts-title"
        className={`min-w-0 flex-1 flex-col overflow-y-auto ${selected ? "hidden lg:flex" : "flex"}`}
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 pt-10 pb-16">
          <header className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <h1 id="drafts-title" className="text-xl font-semibold tracking-tight">
                Drafts
              </h1>
              <NewDraftButton projects={projects} busy={creating} onCreate={create} />
            </div>
            <p className="text-sm text-pretty text-muted-foreground">
              Keep feature ideas apart, and launch an agent on any of them when you’re ready.
            </p>
          </header>

          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{`Couldn’t create the draft. ${error}`}</AlertDescription>
            </Alert>
          )}

          {view.status === "ready" && projects.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconNoteText />
                </EmptyMedia>
                <EmptyTitle>Add a project first</EmptyTitle>
                <EmptyDescription>
                  Each draft belongs to a project, so its agent knows which repositories to work in.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" size="sm" render={<Link to="/settings/projects" />}>
                  Open projects
                </Button>
              </EmptyContent>
            </Empty>
          ) : total === 0 ? (
            view.status === "ready" && (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <IconNoteText />
                  </EmptyMedia>
                  <EmptyTitle>No drafts yet</EmptyTitle>
                  <EmptyDescription>
                    Write down a feature idea now and start an agent on it later.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )
          ) : (
            <>
              <InputGroup className="max-w-64">
                <InputGroupAddon>
                  <IconMagnifyingGlass aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  ref={filter}
                  type="search"
                  aria-label="Filter drafts by title or prompt"
                  placeholder="Filter"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && query) {
                      event.preventDefault();
                      setQuery("");
                    } else if (event.key === "ArrowDown") {
                      event.preventDefault();
                      document
                        .querySelector<HTMLElement>("[data-draft-row][tabindex='0']")
                        ?.focus();
                    }
                  }}
                />
                <InputGroupAddon align="inline-end">
                  <Kbd>/</Kbd>
                </InputGroupAddon>
              </InputGroup>

              {groups.length > 0 ? (
                <DraftGroups
                  groups={groups}
                  now={now}
                  selectedId={selected ? selectedId : null}
                  onSelect={select}
                  onEscape={close}
                />
              ) : (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>{`Nothing matches “${query.trim()}”`}</EmptyTitle>
                    <EmptyDescription>Try a word from a draft’s title or prompt.</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                      Clear filter
                    </Button>
                  </EmptyContent>
                </Empty>
              )}
            </>
          )}
        </div>
      </section>

      {selected && selectedProject && (
        <aside
          data-draft-editor
          aria-label="Draft"
          className="flex min-w-0 flex-1 flex-col overflow-y-auto border-border/60 lg:max-w-2xl lg:border-s"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || isTyping(event.target)) return;
            event.preventDefault();
            close();
          }}
        >
          <DraftEditor
            key={selected.id}
            draft={selected}
            project={selectedProject}
            now={now}
            headingRef={detailHeading}
            onClose={close}
            onDeleted={() => setSelectedId(null)}
          />
        </aside>
      )}
    </div>
  );
}
