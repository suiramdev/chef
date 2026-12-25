import { forgeCopy, forgeKindOf } from "@chef/client-runtime/forge-copy";
import { groupItems, matches, noFilters, passes } from "@chef/client-runtime/forge-item-groups";
import { forgeRepositoryKey } from "@chef/client-runtime/forge-repository";
import type { ForgeItemKind, ForgeItems, ForgeItemScope } from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import NumberFlow from "@number-flow/react";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDone } from "@pixilui/icons/react/done";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconSearch } from "@pixilui/icons/react/search";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useForgeRepositories } from "../model/forge-repositories";
import { useForgeItems } from "../model/use-forge-items";
import { ago } from "./item-parts";
import { ItemFilters } from "./ItemFilters";
import { ItemList } from "./ItemList";

import "./contributions.css";

const kinds: ReadonlyArray<ForgeItemKind> = ["pull-request", "issue"];
const rowSkeletons = ["first", "second", "third", "fourth", "fifth"];

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

function Loading() {
  return (
    <div role="status" className="flex flex-col gap-1 px-3">
      <span className="sr-only">Loading…</span>
      <Skeleton className="mb-2 h-3 w-28" />
      {rowSkeletons.map((row) => (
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

function Problem({ problem }: { problem: ForgeItems["problems"][number] }) {
  if (problem.reason === "failed")
    return (
      <Alert role="status">
        <AlertDescription>{problem.message}</AlertDescription>
      </Alert>
    );

  return (
    <Alert role="status">
      {problem.reason === "sign-in" && (
        <AlertTitle>{`You’re signed out of ${problem.hostname}`}</AlertTitle>
      )}
      <AlertDescription>{problem.message}</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" render={<Link to="/settings/source-control" />}>
          {problem.reason === "sign-in" ? "Sign in" : "Open settings"}
        </Button>
      </AlertAction>
    </Alert>
  );
}

export function ContributionsPage({ kind }: { kind: ForgeItemKind }) {
  const navigate = useNavigate();
  const now = useMinuteClock();
  const repositories = useForgeRepositories();
  const [scope, setScope] = useState<ForgeItemScope>({ involving: true, state: "open" });
  const [filters, setFilters] = useState(noFilters);
  const [query, setQuery] = useState("");
  const { load, refresh } = useForgeItems(scope);
  const filter = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);
  const introduced = useRef(false);
  const { forgeItems } = load;
  const items = forgeItems?.items ?? [];
  const filtered = items.filter((item) => passes(item, filters));
  const ofKind = filtered.filter((item) => item.kind === kind);
  const search = query.trim();
  const visible = search ? ofKind.filter((item) => matches(item, search)) : ofKind;
  const narrowed = search !== "" || filters.repository !== null || filters.labels.size > 0;
  const forge = forgeKindOf([
    ...items.map((item) => item.provider),
    ...repositories.map(({ target }) => target.provider),
  ]);

  const copy = forgeCopy(forge);
  const noun = kind === "issue" ? "issues" : copy.requests;
  const chosen = repositories.find(({ key }) => key === filters.repository);
  const listed = [
    ...new Map(
      [...repositories.map(({ target }) => target), ...items].map((item) => [
        forgeRepositoryKey(item),
        item,
      ]),
    ).values(),
  ];

  useEffect(() => {
    function focusFilter(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      filter.current?.focus();
    }

    window.addEventListener("keydown", focusFilter);

    return () => window.removeEventListener("keydown", focusFilter);
  }, []);

  const newRequest = (size: "default" | "sm") => (
    <Button
      size={size}
      render={
        <Link
          to="/contributions/new"
          search={chosen?.repositoryIds[0] ? { repositoryId: chosen.repositoryIds[0] } : {}}
        />
      }
    >
      <IconAdd aria-hidden="true" data-icon="inline-start" />
      {`New ${copy.request}`}
    </Button>
  );

  function clearFilters() {
    setQuery("");
    setFilters(noFilters);
    filter.current?.focus();
  }

  return (
    <ScrollArea
      render={<section ref={page} />}
      aria-labelledby="contributions-title"
      aria-busy={load.loading}
      className="min-h-0 min-w-0 flex-1"
    >
      <div className="relative mx-auto flex w-full max-w-5xl flex-col gap-5 px-6 pt-9 pb-16">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="contributions-title" className="text-xl font-semibold tracking-tight">
            Contributions
          </h1>
          <div className="flex items-center gap-2">
            {load.loadedAt !== undefined && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {`Updated ${ago(new Date(load.loadedAt).toISOString(), now)}`}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh contributions"
              aria-busy={load.loading}
              disabled={load.loading}
              onClick={refresh}
            >
              <IconRegenerate aria-hidden="true" />
            </Button>
            {repositories.length > 0 && newRequest("default")}
          </div>
        </header>

        {load.error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>
              {forgeItems
                ? "Couldn’t refresh. Showing the last results."
                : `Couldn’t load your contributions. ${load.error}`}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={refresh}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        )}

        {forgeItems?.problems.map((problem) => (
          <Problem key={problem.hostname} problem={problem} />
        ))}

        {forgeItems?.repositories === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <IconPullRequest />
              </EmptyMedia>
              <EmptyTitle>No GitHub or GitLab repository yet</EmptyTitle>
              <EmptyDescription>
                Add a project with one to read its pull requests and issues here.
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
            onValueChange={(value) =>
              void navigate({
                to: "/contributions",
                search: { kind: value === "issue" ? "issue" : "pull-request" },
                replace: true,
              })
            }
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-3">
              <TabsList aria-label="Show">
                {kinds.map((value) => (
                  <TabsTrigger key={value} value={value}>
                    {value === "issue" ? "Issues" : copy.Requests}
                    {forgeItems && (forgeItems.problems.length === 0 || items.length > 0) && (
                      <span className="text-muted-foreground tabular-nums">
                        <NumberFlow value={filtered.filter((item) => item.kind === value).length} />
                      </span>
                    )}
                  </TabsTrigger>
                ))}
              </TabsList>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <ItemFilters
                  items={items.filter((item) => item.kind === kind)}
                  repositories={listed}
                  scope={scope}
                  filters={filters}
                  onScopeChange={setScope}
                  onFiltersChange={setFilters}
                />
                <InputGroup className="w-48">
                  <InputGroupAddon>
                    <IconSearch aria-hidden="true" />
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
                        page.current
                          ?.querySelector<HTMLElement>("[data-item-row][tabindex='0']")
                          ?.focus();
                      }
                    }}
                  />
                  <InputGroupAddon align="inline-end">
                    <Kbd>/</Kbd>
                  </InputGroupAddon>
                </InputGroup>
              </div>
            </div>

            <TabsContent value={kind} className="mt-4">
              {!forgeItems ? (
                load.loading && <Loading />
              ) : visible.length > 0 ? (
                <ItemList
                  key={`${scope.involving}:${scope.state}`}
                  groups={scope.involving ? groupItems(visible, kind) : undefined}
                  flat={scope.involving ? undefined : visible}
                  label={kind === "issue" ? "Issues" : copy.Requests}
                  now={now}
                  introduced={introduced}
                />
              ) : narrowed && items.some((item) => item.kind === kind) ? (
                <Empty>
                  <EmptyHeader>
                    <EmptyTitle>
                      {search ? `Nothing matches “${search}”` : `No ${noun} match these filters`}
                    </EmptyTitle>
                    <EmptyDescription>
                      Try a repository, a number like #42, an author or a label.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="outline" size="sm" onClick={clearFilters}>
                      {search && filters === noFilters ? "Clear filter" : "Clear filters"}
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                forgeItems.problems.length === 0 && (
                  <Empty>
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <IconDone />
                      </EmptyMedia>
                      <EmptyTitle>
                        {`No ${scope.state} ${noun}${scope.involving ? " involve you" : ""}`}
                      </EmptyTitle>
                      <EmptyDescription>
                        {!scope.involving
                          ? `${scope.state === "open" ? "Open" : "Closed"} ${noun} in your projects’ repositories show up here.`
                          : kind === "issue"
                            ? "Ones you open or are assigned to show up here."
                            : "Ones you open, are assigned to or are asked to review show up here."}
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <div className="flex flex-wrap justify-center gap-2">
                        {scope.involving && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setScope({ ...scope, involving: false })}
                          >
                            {`Show all ${scope.state}`}
                          </Button>
                        )}
                        {kind === "pull-request" && repositories.length > 0 && newRequest("sm")}
                      </div>
                    </EmptyContent>
                  </Empty>
                )
              )}
            </TabsContent>
          </Tabs>
        )}
      </div>
    </ScrollArea>
  );
}
