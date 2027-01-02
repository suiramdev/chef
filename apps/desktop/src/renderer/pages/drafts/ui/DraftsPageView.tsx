import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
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
import { Speck } from "@chef/ui/components/speck";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconNote } from "@pixilui/icons/react/note";
import { IconSearch } from "@pixilui/icons/react/search";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function DraftActionView({
  label,
  icon,
  destructive = false,
  separated = false,
  onSelect,
}: {
  label: string;
  icon: ReactNode;
  destructive?: boolean;
  separated?: boolean;
  onSelect(): void;
}) {
  return (
    <>
      {separated && <ContextMenuSeparator />}
      <ContextMenuItem variant={destructive ? "destructive" : "default"} onClick={onSelect}>
        {icon}
        {label}
      </ContextMenuItem>
    </>
  );
}

export function DraftRowView({
  draftId,
  title,
  preview,
  updated,
  now,
  selected = false,
  improving = false,
  focusable,
  actions,
  onSelect,
}: {
  draftId: string;
  title: string;
  preview?: string;
  updated: string;
  now: number;
  selected?: boolean;
  improving?: boolean;
  focusable: boolean;
  actions: ReactNode;
  onSelect(): void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <li>
      <ContextMenu onOpenChange={setMenuOpen}>
        <ContextMenuTrigger
          render={<button type="button" />}
          data-draft-row={draftId}
          data-menu-open={menuOpen ? "" : undefined}
          aria-current={selected || undefined}
          tabIndex={focusable ? 0 : -1}
          onClick={onSelect}
          className="flex w-full flex-col gap-0.5 rounded-control px-2.5 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-active hover:bg-hover data-menu-open:bg-hover motion-safe:transition-colors motion-safe:duration-150"
        >
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-body weight-semibold">{title}</span>
            {improving && (
              <span className="flex shrink-0 self-center text-muted-foreground">
                <span className="sr-only">AI working</span>
                <Speck state="busy" />
              </span>
            )}
            <time
              dateTime={updated}
              className="shrink-0 text-caption text-muted-foreground tabular-nums"
            >
              {formatCompactRelativeTime(updated, now)}
            </time>
          </span>
          <span className="truncate text-caption text-muted-foreground">
            {preview ?? "Empty draft"}
          </span>
        </ContextMenuTrigger>
        <ContextMenuContent>{actions}</ContextMenuContent>
      </ContextMenu>
    </li>
  );
}

export function DraftRowsView({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-px">{children}</ul>;
}

export function DraftGroupView({
  projectId,
  name,
  pending,
  launched,
  open,
  children,
  launchedRows,
  onToggle,
}: {
  projectId: string;
  name: string;
  pending: number;
  launched: number;
  open: boolean;
  children?: ReactNode;
  launchedRows?: ReactNode;
  onToggle(): void;
}) {
  return (
    <section aria-labelledby={`draft-group-${projectId}`}>
      <h2
        id={`draft-group-${projectId}`}
        className="mb-1 flex items-center gap-1.5 px-2.5 text-caption weight-semibold text-muted-foreground"
      >
        <span className="truncate">{name}</span>
        <span className="tabular-nums">{pending}</span>
      </h2>
      {pending > 0 ? (
        children
      ) : (
        <p className="px-2.5 py-1 text-caption text-muted-foreground">
          Every draft here has been launched.
        </p>
      )}
      {launched > 0 && (
        <div className="mt-1">
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={open}
            aria-controls={`draft-launched-${projectId}`}
            onClick={onToggle}
          >
            <IconForward aria-hidden="true" className="rtl:-scale-x-100" />
            {`Launched ${launched}`}
          </Button>
          {open && <div id={`draft-launched-${projectId}`}>{launchedRows}</div>}
        </div>
      )}
    </section>
  );
}

export function DraftGroupsView({
  children,
  onEscape,
}: {
  children: ReactNode;
  onEscape?(): void;
}) {
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && onEscape) {
      event.preventDefault();
      onEscape();

      return;
    }

    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-draft-row]"));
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

  return (
    <div onKeyDown={move} className="flex flex-col gap-5">
      {children}
    </div>
  );
}

export function ProjectOptionView({ name, onSelect }: { name: string; onSelect(): void }) {
  return <DropdownMenuItem onClick={onSelect}>{name}</DropdownMenuItem>;
}

export function NewDraftButtonView({
  compact,
  disabled = false,
  projectOptions,
  onCreate,
}: {
  compact: boolean;
  disabled?: boolean;
  projectOptions?: ReactNode;
  onCreate(): void;
}) {
  if (!projectOptions)
    return compact ? (
      <WithTooltip label="New draft">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="New draft"
          disabled={disabled}
          onClick={onCreate}
        >
          <IconAdd aria-hidden="true" />
        </Button>
      </WithTooltip>
    ) : (
      <Button size="sm" disabled={disabled} onClick={onCreate}>
        <IconAdd aria-hidden="true" />
        New draft
      </Button>
    );

  return (
    <DropdownMenu>
      {compact ? (
        <WithTooltip label="New draft">
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon-sm" aria-label="New draft" disabled={disabled} />
            }
          >
            <IconAdd aria-hidden="true" />
          </DropdownMenuTrigger>
        </WithTooltip>
      ) : (
        <DropdownMenuTrigger render={<Button size="sm" disabled={disabled} />}>
          <IconAdd aria-hidden="true" />
          New draft
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent align={compact ? "end" : "center"} className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>New draft in</DropdownMenuLabel>
          {projectOptions}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DraftsNoteView({ query }: { query?: string }) {
  return (
    <p className="px-2.5 py-1 text-body text-pretty text-muted-foreground">
      {query === undefined ? "No drafts yet." : `Nothing matches “${query}”.`}
    </p>
  );
}

export function DraftsListView({
  open,
  newDraft,
  query,
  error,
  children,
  onQueryChange,
}: {
  open: boolean;
  newDraft: ReactNode;
  query: string;
  error?: string;
  children: ReactNode;
  onQueryChange(query: string): void;
}) {
  const filter = useRef<HTMLInputElement>(null);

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

  return (
    <section
      aria-labelledby="drafts-title"
      className={`min-h-0 w-full shrink-0 flex-col border-border/60 lg:flex lg:w-72 lg:border-e xl:w-80 ${open ? "hidden" : "flex"}`}
    >
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 ps-4 pe-2">
        <h1 id="drafts-title" className="text-subtitle weight-semibold">
          Drafts
        </h1>
        {newDraft}
      </header>
      <div className="px-3 pb-2">
        <InputGroup>
          <InputGroupAddon>
            <IconSearch aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            ref={filter}
            type="search"
            aria-label="Filter drafts by title or text"
            placeholder="Filter"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                onQueryChange("");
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
        <p role="alert" className="px-4 pb-2 text-caption text-destructive">
          {`Couldn’t create the draft. ${error}`}
        </p>
      )}
      <ScrollArea className="min-h-0 flex-1">
        <div className="px-1.5 pt-2 pb-6">{children}</div>
      </ScrollArea>
    </section>
  );
}

export function NoDraftOpenView({
  reason,
  newDraft,
}: {
  reason: "no-projects" | "no-drafts" | "none-open";
  newDraft?: ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconNote />
          </EmptyMedia>
          <EmptyTitle>
            {reason === "no-projects"
              ? "Add a project first"
              : reason === "no-drafts"
                ? "Write down your first feature idea"
                : "Pick a draft to keep writing"}
          </EmptyTitle>
          <EmptyDescription>
            {reason === "no-projects"
              ? "Each draft belongs to a project, so its agent knows which code to work in."
              : "Shape the spec in markdown, polish it with AI, then launch an agent on it when it’s ready."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          {reason === "no-projects" ? (
            <Button variant="outline" size="sm" render={<Link to="/settings/projects" />}>
              Open projects
            </Button>
          ) : (
            newDraft
          )}
        </EmptyContent>
      </Empty>
    </div>
  );
}

export function DraftsPageView({
  open,
  list,
  editor,
  dialog,
  onClose,
}: {
  open: boolean;
  list: ReactNode;
  editor: ReactNode;
  dialog?: ReactNode;
  onClose(): void;
}) {
  return (
    <div className="flex min-h-0 flex-1">
      {list}

      <section
        aria-label="Draft editor"
        className={`min-w-0 flex-1 flex-col ${open ? "flex" : "hidden lg:flex"}`}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || isTyping(event.target) || event.defaultPrevented) return;
          event.preventDefault();
          onClose();
        }}
      >
        {editor}
      </section>

      {dialog}
    </div>
  );
}
