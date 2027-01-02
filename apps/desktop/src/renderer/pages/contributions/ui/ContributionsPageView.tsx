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
import { WithTooltip } from "@chef/ui/components/tooltip";
import NumberFlow from "@number-flow/react";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDone } from "@pixilui/icons/react/done";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconSearch } from "@pixilui/icons/react/search";
import { Link } from "@tanstack/react-router";
import type { ReactNode, Ref } from "react";

type Kind = "pull-request" | "issue";

const kinds: ReadonlyArray<Kind> = ["pull-request", "issue"];
const rowSkeletons = ["first", "second", "third", "fourth", "fifth"];

export function LoadingItemsView() {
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

export function ProblemView({
  hostname,
  reason,
  message,
}: {
  hostname: string;
  reason: "missing-cli" | "sign-in" | "failed";
  message: string;
}) {
  if (reason === "failed")
    return (
      <Alert role="status">
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    );

  return (
    <Alert role="status">
      {reason === "sign-in" && <AlertTitle>{`You’re signed out of ${hostname}`}</AlertTitle>}
      <AlertDescription>{message}</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" render={<Link to="/settings/source-control" />}>
          {reason === "sign-in" ? "Sign in" : "Open settings"}
        </Button>
      </AlertAction>
    </Alert>
  );
}

export function NewRequestView({
  size = "default",
  request,
  repositoryId,
}: {
  size?: "default" | "sm";
  request: string;
  repositoryId?: string;
}) {
  return (
    <Button
      size={size}
      render={<Link to="/contributions/new" search={repositoryId ? { repositoryId } : {}} />}
    >
      <IconAdd aria-hidden="true" data-icon="inline-start" />
      {`New ${request}`}
    </Button>
  );
}

export function NoRepositoriesView() {
  return (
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
  );
}

export function NoMatchView({
  search,
  noun,
  onlySearch,
  onClear,
}: {
  search: string;
  noun: string;
  onlySearch: boolean;
  onClear(): void;
}) {
  return (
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
        <Button variant="outline" size="sm" onClick={onClear}>
          {onlySearch ? "Clear filter" : "Clear filters"}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function NoItemsView({
  kind,
  noun,
  state,
  involving,
  newRequest,
  onShowAll,
}: {
  kind: Kind;
  noun: string;
  state: "open" | "closed";
  involving: boolean;
  newRequest?: ReactNode;
  onShowAll(): void;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconDone />
        </EmptyMedia>
        <EmptyTitle>{`No ${state} ${noun}${involving ? " involve you" : ""}`}</EmptyTitle>
        <EmptyDescription>
          {!involving
            ? `${state === "open" ? "Open" : "Closed"} ${noun} in your projects’ repositories show up here.`
            : kind === "issue"
              ? "Ones you open or are assigned to show up here."
              : "Ones you open, are assigned to or are asked to review show up here."}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap justify-center gap-2">
          {involving && (
            <Button variant="outline" size="sm" onClick={onShowAll}>
              {`Show all ${state}`}
            </Button>
          )}
          {newRequest}
        </div>
      </EmptyContent>
    </Empty>
  );
}

export function ItemTabsPanelView({
  filterRef,
  kind,
  requestsLabel,
  requests,
  issues,
  filters,
  query,
  children,
  onKindChange,
  onQueryChange,
  onEnterList,
}: {
  filterRef?: Ref<HTMLInputElement>;
  kind: Kind;
  requestsLabel: string;
  requests?: number;
  issues?: number;
  filters: ReactNode;
  query: string;
  children: ReactNode;
  onKindChange(kind: Kind): void;
  onQueryChange(query: string): void;
  onEnterList(): void;
}) {
  const counts: Record<Kind, number | undefined> = { "pull-request": requests, issue: issues };

  return (
    <Tabs
      value={kind}
      onValueChange={(value) => onKindChange(value === "issue" ? "issue" : "pull-request")}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-3">
        <TabsList aria-label="Show">
          {kinds.map((value) => (
            <TabsTrigger key={value} value={value}>
              {value === "issue" ? "Issues" : requestsLabel}
              {counts[value] !== undefined && (
                <span className="text-muted-foreground tabular-nums">
                  <NumberFlow value={counts[value]} />
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {filters}
          <InputGroup className="w-48">
            <InputGroupAddon>
              <IconSearch aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              ref={filterRef}
              type="search"
              aria-label="Filter by title, repository, number, author or label"
              placeholder="Filter"
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  onQueryChange("");
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  onEnterList();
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
        {children}
      </TabsContent>
    </Tabs>
  );
}

export function ContributionsPageView({
  ref,
  loading,
  updated,
  newRequest,
  error,
  problems,
  children,
  onRefresh,
}: {
  ref?: Ref<HTMLElement>;
  loading: boolean;
  updated?: string;
  newRequest?: ReactNode;
  error?: string;
  problems?: ReactNode;
  children: ReactNode;
  onRefresh(): void;
}) {
  return (
    <ScrollArea
      render={<section ref={ref} />}
      aria-labelledby="contributions-title"
      aria-busy={loading}
      className="min-h-0 min-w-0 flex-1"
    >
      <div className="relative mx-auto flex w-full max-w-5xl flex-col gap-5 px-6 pt-10 pb-16">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="contributions-title" className="text-display weight-bold">
            Contributions
          </h1>
          <div className="flex items-center gap-2">
            {updated !== undefined && (
              <span className="text-caption text-muted-foreground tabular-nums">
                {`Updated ${updated}`}
              </span>
            )}
            <WithTooltip label="Refresh contributions">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Refresh contributions"
                aria-busy={loading}
                disabled={loading}
                onClick={onRefresh}
              >
                <IconRegenerate aria-hidden="true" />
              </Button>
            </WithTooltip>
            {newRequest}
          </div>
        </header>

        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={onRefresh}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        )}

        {problems}
        {children}
      </div>
    </ScrollArea>
  );
}
