import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconBubble2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubble2";
import { IconInboxChecked } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconInboxChecked";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import type { ForgeItem } from "@chef/domain";
import { Alert, AlertAction, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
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
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import NumberFlow from "@number-flow/react";
import { Link } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";

import { useDesktopState } from "../../../shared/api";
import { forgeCopy, forgeKindOf, type ForgeCopyKind } from "../../../shared/lib/forge-copy";
import { formatCompactRelativeTime, useMinuteClock } from "../../../shared/lib/relative-time";
import { enter } from "../lib/motion";
import { groupItems, itemKey, matches, type ItemGroup, type ItemKind } from "../model/items";
import { useForgeItems } from "../model/use-forge-items";
import {
  ChecksIcon,
  ForgeBadge,
  itemReference,
  ItemStateIcon,
  LabelDot,
  reviewLabels,
  stateLabel,
} from "./item-parts";
import { ItemDetail } from "./ItemDetail";

import "./pull-requests.css";

function kindCopy(
  forge: ForgeCopyKind,
): Record<ItemKind, { label: string; none: string; noneDetail: string }> {
  const { Requests, requests } = forgeCopy(forge);

  return {
    "pull-request": {
      label: Requests,
      none: `No ${requests} waiting on you`,
      noneDetail: `Open ${forge === "github" || forge === "gitlab" ? requests : "PRs and MRs"} you opened, are assigned to, or need to review show up here.`,
    },
    issue: {
      label: "Issues",
      none: "No open issues on your plate",
      noneDetail: "Open issues you opened or are assigned to show up here.",
    },
  };
}

const staggered = 8;

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function ItemRow({
  item,
  now,
  selected,
  focusable,
  onSelect,
}: {
  item: ForgeItem;
  now: number;
  selected: boolean;
  focusable: boolean;
  onSelect(): void;
}) {
  const shownLabels = item.labels.slice(0, 3);

  return (
    <li>
      <button
        type="button"
        data-item-row={itemKey(item)}
        aria-current={selected || undefined}
        tabIndex={focusable ? 0 : -1}
        onClick={onSelect}
        className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-start outline-none focus-visible:outline-2 focus-visible:outline-ring aria-[current=true]:bg-muted"
      >
        <ItemStateIcon item={item} className="mt-0.5 size-4" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              <span className="sr-only">{`${stateLabel(item)}: `}</span>
              {item.title}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
              {item.checks && <ChecksIcon state={item.checks} />}
              {item.comments > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  <IconBubble2 aria-hidden="true" className="size-3.5" />
                  {item.comments}
                  <span className="sr-only">{item.comments === 1 ? " comment" : " comments"}</span>
                </span>
              )}
              <time dateTime={item.updatedAt}>
                {formatCompactRelativeTime(item.updatedAt, now)}
              </time>
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <ForgeBadge item={item} />
            <span className="truncate tabular-nums">{itemReference(item)}</span>
            {item.author && !item.relations.includes("authored") && (
              <>
                <span aria-hidden="true">·</span>
                <span className="shrink-0">{item.author}</span>
              </>
            )}
            {item.review && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`shrink-0 ${item.review === "changes-requested" ? "text-destructive" : ""}`}
                >
                  {reviewLabels[item.review]}
                </span>
              </>
            )}
            {shownLabels.map((label) => (
              <span key={label.name} className="inline-flex min-w-0 shrink items-center gap-1">
                <LabelDot color={label.color} />
                <span className="truncate">{label.name}</span>
              </span>
            ))}
          </span>
        </span>
      </button>
    </li>
  );
}

function ItemGroups({
  groups,
  now,
  introduced,
  selectedKey,
  onSelect,
  onEscape,
}: {
  groups: ReadonlyArray<ItemGroup>;
  now: number;
  introduced: RefObject<boolean>;
  selectedKey: string | null;
  onSelect(item: ForgeItem): void;
  onEscape(): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const keys = groups.flatMap((group) => group.items.map(itemKey));
  const focusKey = selectedKey && keys.includes(selectedKey) ? selectedKey : keys[0];

  useLayoutEffect(() => {
    if (introduced.current) return;
    introduced.current = true;
    list.current
      ?.querySelectorAll<HTMLElement>("[data-item-row]")
      .forEach((row, index) => index < staggered && enter(row, "rise", index * 30));
  }, [introduced]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && selectedKey) {
      event.preventDefault();
      onEscape();

      return;
    }

    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>("[data-item-row]") ?? []);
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
    <div ref={list} onKeyDown={move} className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.relation} aria-labelledby={`forge-group-${group.relation}`}>
          <h2
            id={`forge-group-${group.relation}`}
            className="mb-1 flex items-center gap-1.5 px-3 text-xs font-medium text-muted-foreground"
          >
            {group.title}
            <span className="tabular-nums">{group.items.length}</span>
          </h2>
          <ul className="flex flex-col">
            {group.items.map((item) => {
              const key = itemKey(item);

              return (
                <ItemRow
                  key={key}
                  item={item}
                  now={now}
                  selected={key === selectedKey}
                  focusable={key === focusKey}
                  onSelect={() => onSelect(item)}
                />
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Loading() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-1 px-3">
      <Skeleton className="mb-2 h-3 w-28" />
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} className="flex gap-3 py-2.5">
          <Skeleton className="size-4" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Updated({ loadedAt, now }: { loadedAt: number; now: number }) {
  const ago = formatCompactRelativeTime(new Date(loadedAt).toISOString(), Math.max(now, loadedAt));

  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {ago === "now" ? "Updated just now" : `Updated ${ago} ago`}
    </span>
  );
}

export function PullRequestsPage() {
  const { load, refresh } = useForgeItems();
  const { view } = useDesktopState();
  const now = useMinuteClock();
  const [kind, setKind] = useState<ItemKind>("pull-request");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const filter = useRef<HTMLInputElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<string | null>(null);
  const introduced = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const forgeItems = load.forgeItems;
  const items = forgeItems?.items ?? [];
  const visible = query.trim() ? items.filter((item) => matches(item, query.trim())) : items;
  const groups = groupItems(visible, kind);
  const selected = groups
    .flatMap((group) => group.items)
    .find((item) => itemKey(item) === selectedKey);

  const panelOpen = selected !== undefined;

  const counts = {
    "pull-request": items.filter((item) => item.kind === "pull-request").length,
    issue: items.filter((item) => item.kind === "issue").length,
  };

  useLayoutEffect(() => {
    if (panelOpen && panel.current) enter(panel.current, "slide", 0);
  }, [panelOpen]);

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

  function select(item: ForgeItem) {
    const key = itemKey(item);
    returnFocus.current = key;
    setSelectedKey(key);
    requestAnimationFrame(() => {
      if (window.matchMedia("(min-width: 64rem)").matches) return;
      detailHeading.current?.focus();
    });
  }

  function close() {
    const key = returnFocus.current ?? selectedKey;
    setSelectedKey(null);
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-item-row="${CSS.escape(key ?? "")}"]`)?.focus(),
    );
  }

  const noRepositories = forgeItems?.repositories === 0;
  const forge = forgeKindOf([
    ...items.map((item) => item.provider),
    ...(view.status === "ready"
      ? view.snapshot.projects.flatMap((project) =>
          project.archivedAt === null
            ? project.repositories.map((repository) => repository.provider)
            : [],
        )
      : []),
  ]);

  const copy = forgeCopy(forge);
  const kinds = kindCopy(forge);
  const both = `${copy.requests} and issues`;

  return (
    <div className="flex min-h-0 flex-1">
      <ScrollArea
        render={<section />}
        aria-labelledby="forge-items-title"
        aria-busy={load.loading}
        className={`min-w-0 flex-1 ${selected ? "hidden lg:block" : ""}`}
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 pt-10 pb-16">
          <header className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <h1 id="forge-items-title" className="text-xl font-semibold tracking-tight">
                {`${copy.Requests} & issues`}
              </h1>
              <div className="flex items-center gap-2">
                {load.loadedAt !== undefined && <Updated loadedAt={load.loadedAt} now={now} />}
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Refresh ${both}`}
                  disabled={load.loading}
                  onClick={refresh}
                >
                  {load.loading ? <Spinner /> : <IconArrowRotateClockwise aria-hidden="true" />}
                </Button>
              </div>
            </div>
            <p className="text-sm text-pretty text-muted-foreground">
              {forgeItems && forgeItems.repositories > 0
                ? `Open work involving you across ${forgeItems.repositories === 1 ? `1 ${copy.repository}` : `${forgeItems.repositories} ${copy.repositories}`} in your projects.`
                : `Open work involving you in your projects’ ${copy.repositories}.`}
            </p>
          </header>

          {load.error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>
                {forgeItems
                  ? "Couldn’t refresh. Showing the last results."
                  : `Couldn’t load your ${both}.`}
              </AlertDescription>
              <AlertAction>
                <Button variant="outline" size="sm" onClick={refresh}>
                  Retry
                </Button>
              </AlertAction>
            </Alert>
          )}

          {forgeItems?.problems.map((problem) => (
            <Alert key={problem.hostname} role="status">
              <AlertDescription>{problem.message}</AlertDescription>
            </Alert>
          ))}

          {noRepositories ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconPullRequest />
                </EmptyMedia>
                <EmptyTitle>No forge repositories yet</EmptyTitle>
                <EmptyDescription>
                  Add a project with a GitHub or GitLab remote and its change requests and issues
                  show up here.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" size="sm" render={<Link to="/settings/projects" />}>
                  Open projects
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <Tabs
              value={kind}
              onValueChange={(value) => {
                setKind(value === "issue" ? "issue" : "pull-request");
                setSelectedKey(null);
              }}
            >
              <div className="flex flex-wrap items-center gap-3">
                <TabsList aria-label="Show">
                  {(["pull-request", "issue"] as const).map((value) => (
                    <TabsTrigger key={value} value={value}>
                      {kinds[value].label}
                      {forgeItems && (forgeItems.problems.length === 0 || items.length > 0) && (
                        <span className="text-muted-foreground tabular-nums">
                          <NumberFlow value={counts[value]} />
                        </span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <InputGroup className="max-w-64 min-w-40 flex-1">
                  <InputGroupAddon>
                    <IconMagnifyingGlass aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupInput
                    ref={filter}
                    type="search"
                    aria-label="Filter by title, repository, number, author or label"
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
                          .querySelector<HTMLElement>("[data-item-row][tabindex='0']")
                          ?.focus();
                      }
                    }}
                  />
                  <InputGroupAddon align="inline-end">
                    <Kbd>/</Kbd>
                  </InputGroupAddon>
                </InputGroup>
              </div>

              <TabsContent value={kind} className="mt-3">
                {!forgeItems ? (
                  load.loading && <Loading />
                ) : groups.length > 0 ? (
                  <ItemGroups
                    groups={groups}
                    now={now}
                    introduced={introduced}
                    selectedKey={selected ? selectedKey : null}
                    onSelect={select}
                    onEscape={close}
                  />
                ) : query.trim() && counts[kind] > 0 ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>{`Nothing matches “${query.trim()}”`}</EmptyTitle>
                      <EmptyDescription>
                        Try a repository, a number like #42, an author or a label.
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                        Clear filter
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  forgeItems.problems.length === 0 && (
                    <Empty>
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <IconInboxChecked />
                        </EmptyMedia>
                        <EmptyTitle>{kinds[kind].none}</EmptyTitle>
                        <EmptyDescription>{kinds[kind].noneDetail}</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  )
                )}
              </TabsContent>
            </Tabs>
          )}
        </div>
      </ScrollArea>

      {selected && (
        <ScrollArea
          render={<aside />}
          ref={panel}
          aria-label="Details"
          className="min-w-0 flex-1 border-border/60 lg:max-w-xl lg:border-s"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || isTyping(event.target)) return;
            event.preventDefault();
            close();
          }}
        >
          <ItemDetail item={selected} now={now} headingRef={detailHeading} onClose={close} />
        </ScrollArea>
      )}
    </div>
  );
}
