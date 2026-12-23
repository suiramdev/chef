import type { ForgeTimelineEntry } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconDone } from "@pixilui/icons/react/done";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { parseFilePatch, patchExcerpt } from "../lib/patch";
import { DiffView } from "./DiffView";
import { useItem } from "./item-context";
import { Ago, Person } from "./item-parts";
import { WriteBox } from "./WriteBox";

export type ThreadEntry = Extract<ForgeTimelineEntry, { type: "thread" }>;

const excerptLines = 4;

function ThreadExcerpt({ path, hunk }: { path: string; hunk: string }) {
  const diff = useMemo(() => {
    const excerpt = patchExcerpt(hunk, excerptLines);

    return excerpt
      ? parseFilePatch({ path, originalPath: null, status: "modified" }, excerpt)
      : undefined;
  }, [path, hunk]);

  return diff ? (
    <div role="region" aria-label={`Lines of ${path}`} className="border-b">
      <DiffView diff={diff} excerpt />
    </div>
  ) : null;
}

export function ThreadConversation({ thread }: { thread: ThreadEntry }) {
  const { detail, act, announce, now } = useItem();
  const [replying, setReplying] = useState(false);
  const [resolving, setResolving] = useState(false);
  const { canComment, canEdit, canWrite, name } = detail.viewer;
  const canResolve = thread.resolvable && (canWrite || canEdit || thread.author === name);

  async function resolve() {
    const resolved = !thread.resolved;
    setResolving(true);

    try {
      await act({ type: "resolve-thread", threadId: thread.id, resolved });
      announce(resolved ? "Thread resolved." : "Thread reopened.");
    } catch (failure) {
      toast.error(resolved ? "Couldn’t resolve the thread" : "Couldn’t reopen the thread", {
        description: userMessage(failure),
      });
    } finally {
      setResolving(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 px-4 py-3">
      {thread.comments.map((comment) => (
        <div key={comment.id} className="flex min-w-0 flex-col gap-1.5 text-sm">
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Person name={comment.author} />
            <Ago timestamp={comment.createdAt} now={now} />
          </p>
          <ResponseMarkdown text={comment.body} />
        </div>
      ))}
      {replying ? (
        <WriteBox
          label="Reply"
          placeholder="Write a reply"
          sendLabel="Reply"
          busyLabel="Sending…"
          failure="Your reply wasn’t posted."
          autoFocus
          onCancel={() => setReplying(false)}
          onSend={async (body) => {
            await act({ type: "reply", threadId: thread.id, body });
            announce("Reply sent.");
            setReplying(false);
          }}
        />
      ) : (
        (canComment || canResolve) && (
          <div className="flex flex-wrap gap-2">
            {canComment && (
              <Button variant="outline" size="sm" onClick={() => setReplying(true)}>
                Reply
              </Button>
            )}
            {canResolve && (
              <Button variant="ghost" size="sm" disabled={resolving} onClick={() => void resolve()}>
                {resolving && <Spinner data-icon="inline-start" aria-hidden />}
                {thread.resolved ? "Unresolve" : "Resolve"}
              </Button>
            )}
          </div>
        )
      )}
    </div>
  );
}

export function ReviewThread({ thread }: { thread: ThreadEntry }) {
  return (
    <article
      aria-label={thread.path ? `Thread on ${thread.path}` : "Thread"}
      className="min-w-0 overflow-hidden rounded-xl border"
    >
      {(thread.path || thread.resolved || thread.outdated) && (
        <header className="flex min-w-0 items-center gap-2 border-b px-4 py-2.5 text-xs">
          <span className="flex min-w-0 flex-1 items-baseline gap-2 font-mono">
            <span className="truncate">{thread.path ?? "Thread"}</span>
            {thread.line !== null && (
              <span className="shrink-0 text-muted-foreground">{`line ${thread.line}`}</span>
            )}
          </span>
          {thread.outdated && <Badge variant="outline">Outdated</Badge>}
          {thread.resolved && (
            <Badge variant="secondary">
              <IconDone aria-hidden="true" />
              Resolved
            </Badge>
          )}
        </header>
      )}
      {thread.path && thread.diff && <ThreadExcerpt path={thread.path} hunk={thread.diff} />}
      <ThreadConversation thread={thread} />
    </article>
  );
}
