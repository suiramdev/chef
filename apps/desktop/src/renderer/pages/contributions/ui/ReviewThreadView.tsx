import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDone } from "@pixilui/icons/react/done";
import type { ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { DiffExcerpt } from "./DiffView";
import { Ago, Person } from "./item-parts";

export function ThreadCommentView({
  author,
  timestamp,
  now,
  body,
}: {
  author: string | null;
  timestamp: string;
  now: number;
  body: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <Person name={author} />
        <Ago timestamp={timestamp} now={now} />
      </p>
      <ResponseMarkdown text={body} />
    </div>
  );
}

export function ThreadConversationView({
  children,
  replyBox,
  canComment,
  canResolve,
  resolved,
  resolving = false,
  onReply,
  onResolve,
}: {
  children: ReactNode;
  replyBox?: ReactNode;
  canComment: boolean;
  canResolve: boolean;
  resolved: boolean;
  resolving?: boolean;
  onReply(): void;
  onResolve(): void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4 px-4 py-3">
      {children}
      {replyBox ??
        ((canComment || canResolve) && (
          <div className="flex flex-wrap gap-2">
            {canComment && (
              <Button variant="outline" size="sm" onClick={onReply}>
                Reply
              </Button>
            )}
            {canResolve && (
              <Button variant="ghost" size="sm" disabled={resolving} onClick={onResolve}>
                {resolving && <Spinner data-icon="inline-start" aria-hidden />}
                {resolved ? "Unresolve" : "Resolve"}
              </Button>
            )}
          </div>
        ))}
    </div>
  );
}

export function ReviewThreadView({
  path,
  line,
  diff,
  outdated,
  resolved,
  children,
}: {
  path: string | null;
  line: number | null;
  diff: string | null;
  outdated: boolean;
  resolved: boolean;
  children: ReactNode;
}) {
  return (
    <article
      aria-label={path ? `Thread on ${path}` : "Thread"}
      className="min-w-0 overflow-hidden rounded-xl border"
    >
      {(path || resolved || outdated) && (
        <header className="flex min-w-0 items-center gap-2 border-b px-4 py-2.5 text-xs">
          <span className="flex min-w-0 flex-1 items-baseline gap-2 font-mono">
            <span className="truncate">{path ?? "Thread"}</span>
            {line !== null && (
              <span className="shrink-0 text-muted-foreground">{`line ${line}`}</span>
            )}
          </span>
          {outdated && <Badge variant="outline">Outdated</Badge>}
          {resolved && (
            <Badge variant="secondary">
              <IconDone aria-hidden="true" />
              Resolved
            </Badge>
          )}
        </header>
      )}
      {path && diff && <DiffExcerpt path={path} hunk={diff} />}
      {children}
    </article>
  );
}
