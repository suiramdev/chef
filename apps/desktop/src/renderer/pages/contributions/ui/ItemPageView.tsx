import { plural } from "@chef/client-runtime/plural";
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
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode, Ref } from "react";

import type { ItemTab } from "./item-context";
import { Ago, BranchName, ItemStateBadge, LineCounts, Person } from "./item-parts";

const tabs: ReadonlyArray<ItemTab> = ["conversation", "commits", "checks", "files"];

export function MissingItemView() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconPullRequest />
        </EmptyMedia>
        <EmptyTitle>
          <h1>Nothing at this address</h1>
        </EmptyTitle>
        <EmptyDescription>This link doesn’t lead to a pull request or an issue.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/contributions" />}>
          Back to contributions
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function RequestMetaView({
  merged,
  commits,
  baseBranch,
  headBranch,
}: {
  merged: boolean;
  commits: number;
  baseBranch: string;
  headBranch: string;
}) {
  return (
    <>
      <span>{`${merged ? "merged" : "wants to merge"} ${plural(commits, "commit")} into`}</span>
      <BranchName name={baseBranch} />
      <span>from</span>
      <BranchName name={headBranch} />
    </>
  );
}

export function IssueMetaView({
  timestamp,
  now,
  comments,
}: {
  timestamp: string;
  now: number;
  comments: number;
}) {
  return (
    <>
      <Ago timestamp={timestamp} now={now} verb="opened this" />
      <span aria-hidden="true">·</span>
      <span>{plural(comments, "comment")}</span>
    </>
  );
}

export function ItemMetaView({
  kind,
  state,
  draft,
  author,
  viewer,
  children,
}: ComponentProps<typeof ItemStateBadge> & {
  author: string | null;
  viewer: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground">
      <ItemStateBadge kind={kind} state={state} draft={draft} />
      <Person name={author} viewer={viewer} you />
      {children}
    </div>
  );
}

export function ItemTabsView({
  noun,
  checksLabel,
  comments,
  commits,
  checks,
  files,
  additions,
  deletions,
}: {
  noun: string;
  checksLabel: string;
  comments: number;
  commits: number;
  checks: number;
  files: number;
  additions: number;
  deletions: number;
}) {
  const labels: Record<ItemTab, { label: string; count: number }> = {
    conversation: { label: "Conversation", count: comments },
    commits: { label: "Commits", count: commits },
    checks: { label: checksLabel, count: checks },
    files: { label: "Files", count: files },
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <TabsList aria-label={`Views of this ${noun}`}>
        {tabs.map((tab) => (
          <TabsTrigger key={tab} value={tab}>
            {labels[tab].label}
            <span className="text-muted-foreground tabular-nums">{labels[tab].count}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <LineCounts additions={additions} deletions={deletions} />
    </div>
  );
}

export function ColumnsView({
  wide,
  aside,
  children,
}: {
  wide: boolean;
  aside: ReactNode;
  children: ReactNode;
}) {
  const main = (
    <div key="main" className="min-w-0 flex-1">
      {children}
    </div>
  );

  const details = (
    <aside
      key="aside"
      aria-label="Details"
      className={`flex min-w-0 flex-col gap-3 ${wide ? "w-76 shrink-0" : ""}`}
    >
      {aside}
    </aside>
  );

  return (
    <div className={`flex min-w-0 ${wide ? "items-start gap-8" : "flex-col gap-5"}`}>
      {wide ? [main, details] : [details, main]}
    </div>
  );
}

export function IssueContentView({
  wide,
  aside,
  children,
}: {
  wide: boolean;
  aside: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="px-6 pt-5 pb-16">
      <ColumnsView wide={wide} aside={aside}>
        {children}
      </ColumnsView>
    </div>
  );
}

export function RequestContentView({
  tab,
  wide,
  aside,
  conversation,
  commits,
  checks,
  files,
  filesOpened,
}: {
  tab: ItemTab;
  wide: boolean;
  aside: ReactNode;
  conversation: ReactNode;
  commits: ReactNode;
  checks: ReactNode;
  files: ReactNode;
  filesOpened: boolean;
}) {
  return (
    <div className="px-6 pt-5 pb-16">
      <div hidden={tab === "files"}>
        <ColumnsView wide={wide} aside={aside}>
          <TabsContent value="conversation" keepMounted>
            {conversation}
          </TabsContent>
          <TabsContent value="commits">{commits}</TabsContent>
          <TabsContent value="checks">{checks}</TabsContent>
        </ColumnsView>
      </div>
      <TabsContent value="files" keepMounted={filesOpened}>
        {files}
      </TabsContent>
    </div>
  );
}

function LoadingItem() {
  return (
    <div role="status" className="flex flex-col gap-4 px-6 pt-5">
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-32" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}

export function ItemMainView({
  headingRef,
  title,
  loading,
  tab,
  meta,
  actions,
  tabList,
  children,
  onTabChange,
}: {
  headingRef?: Ref<HTMLHeadingElement>;
  title: string;
  loading: boolean;
  tab: ItemTab;
  meta?: ReactNode;
  actions?: ReactNode;
  tabList?: ReactNode;
  children?: ReactNode;
  onTabChange(tab: ItemTab): void;
}) {
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => onTabChange(tabs.find((item) => item === value) ?? "conversation")}
      className="min-w-0"
    >
      <div className="min-w-0">
        <header className="flex min-w-0 flex-col gap-3 border-b px-6 pt-6 pb-3">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 flex-col gap-2.5">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-xl/snug font-semibold tracking-tight text-pretty wrap-break-word outline-none"
              >
                {title}
              </h1>
              {meta ?? (loading && <Skeleton className="h-4 w-64" />)}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
          </div>
          {tabList}
        </header>
        {children ?? (loading && <LoadingItem />)}
      </div>
    </Tabs>
  );
}

export function ItemPageView({
  bodyRef,
  topBar,
  announcement,
  loading,
  error,
  children,
  onRetry,
}: {
  bodyRef?: Ref<HTMLDivElement>;
  topBar: ReactNode;
  announcement: string;
  loading: boolean;
  error?: string;
  children: ReactNode;
  onRetry(): void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {topBar}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <ScrollArea className="min-h-0 flex-1" aria-busy={loading}>
        <div ref={bodyRef} className="relative min-w-0">
          {error && (
            <div className="px-6 pt-4">
              <Alert variant="destructive" role="alert">
                <AlertDescription>{error}</AlertDescription>
                <AlertAction>
                  <Button variant="outline" size="sm" disabled={loading} onClick={onRetry}>
                    Retry
                  </Button>
                </AlertAction>
              </Alert>
            </div>
          )}
          {children}
        </div>
      </ScrollArea>
    </div>
  );
}
