import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { LoadingText } from "@chef/ui/components/spinner";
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
    <div role="status" className="flex items-center justify-center p-6">
      <LoadingText>Loading mission…</LoadingText>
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
