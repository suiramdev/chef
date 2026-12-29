import type { ForgeTimelineEntry } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { useItem } from "./item-context";
import { ReviewThreadView, ThreadCommentView, ThreadConversationView } from "./ReviewThreadView";
import { WriteBox } from "./WriteBox";

export type ThreadEntry = Extract<ForgeTimelineEntry, { type: "thread" }>;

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
    <ThreadConversationView
      canComment={canComment}
      canResolve={canResolve}
      resolved={thread.resolved}
      resolving={resolving}
      onReply={() => setReplying(true)}
      onResolve={() => void resolve()}
      replyBox={
        replying ? (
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
        ) : undefined
      }
    >
      {thread.comments.map((comment) => (
        <ThreadCommentView
          key={comment.id}
          author={comment.author}
          timestamp={comment.createdAt}
          now={now}
          body={comment.body}
        />
      ))}
    </ThreadConversationView>
  );
}

export function ReviewThread({ thread }: { thread: ThreadEntry }) {
  return (
    <ReviewThreadView
      path={thread.path}
      line={thread.line}
      diff={thread.diff}
      outdated={thread.outdated}
      resolved={thread.resolved}
    >
      <ThreadConversation thread={thread} />
    </ReviewThreadView>
  );
}
