import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

const statusLabels = {
  restoring: "Restoring conversation…",
  idle: "No active agent Run",
  preparing: "Preparing project context…",
  running: "Agent responding…",
  "awaiting-approval": "Waiting for your approval",
  completed: "Response complete",
  failed: "Agent failed",
  cancelled: "Agent stopped",
  interrupted: "Agent interrupted",
};

export function MissionLoadingView() {
  return (
    <div aria-busy="true" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <p role="status" className="sr-only">
        Loading mission…
      </p>
      <div aria-hidden="true" className="flex min-h-11 shrink-0 items-center border-b px-4">
        <Skeleton className="h-3.5 w-48" />
      </div>
      <div aria-hidden="true" className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
        <Skeleton className="h-10 w-1/2 self-end" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-3.5 w-5/6" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-2/3" />
        </div>
      </div>
    </div>
  );
}

export function MissionNotFoundView() {
  return (
    <Empty role="region" aria-labelledby="mission-not-found-title">
      <EmptyHeader>
        <EmptyTitle>
          <h1 id="mission-not-found-title">Mission not found</h1>
        </EmptyTitle>
        <EmptyDescription>
          This Mission is no longer available. Start another Mission or choose a Project.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button render={<Link to="/" />}>New mission</Button>
        <Button variant="outline" render={<Link to="/settings/projects" />}>
          View Projects
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function MissionScreenView({
  header,
  sidebar,
  children,
}: {
  header: ReactNode;
  sidebar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {header}
      <div className="@container relative flex min-h-0 min-w-0 flex-1">
        {children}
        {sidebar}
      </div>
    </div>
  );
}

export function MissionContentView({
  covered,
  file,
  children,
}: {
  covered: boolean;
  file?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1" inert={covered}>
        {children}
      </div>
      {file}
    </div>
  );
}

export function NoConversationView({ archived }: { archived: boolean }) {
  return (
    <Empty className="min-w-0 flex-1">
      <EmptyHeader>
        <EmptyTitle>No conversation</EmptyTitle>
        <EmptyDescription>
          {archived
            ? "This mission only holds terminal Sessions. Unarchive it from the sidebar to open its Terminal."
            : "This mission only holds terminal Sessions. Open its Terminal or Changes in the sidebar on the right."}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function RunStatusView({ status }: { status: keyof typeof statusLabels }) {
  return (
    <span role="status" className="sr-only">
      {statusLabels[status]}
    </span>
  );
}
