import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { useState } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { useReviewDraftStore, type DraftComment } from "../model/review-drafts";
import { AiFindingCard } from "./AiFindingCard";
import type { LineNote } from "./DiffView";
import { useItem } from "./item-context";
import { Person } from "./item-parts";
import { ThreadConversation } from "./ReviewThread";
import { WriteBox } from "./WriteBox";

function Draft({ draft }: { draft: DraftComment }) {
  const { itemId, detail } = useItem();
  const [editing, setEditing] = useState(false);

  if (editing)
    return (
      <div className="p-4">
        <WriteBox
          label="Edit comment"
          placeholder="Comment on this line"
          initialBody={draft.body}
          sendLabel="Save"
          busyLabel="Saving…"
          failure="Your comment wasn’t saved."
          autoFocus
          onCancel={() => setEditing(false)}
          onSend={(body) => {
            useReviewDraftStore.getState().commentRewritten(itemId, draft.id, body);
            setEditing(false);
          }}
        />
      </div>
    );

  return (
    <article aria-label="Comment not sent yet" className="flex flex-col gap-2 px-4 py-3 text-sm">
      <header className="flex flex-wrap items-center gap-2 text-xs">
        <Person name={detail.viewer.name} />
        <Badge variant="outline">Not sent yet</Badge>
        <span className="ms-auto flex gap-1">
          <Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => useReviewDraftStore.getState().commentDiscarded(itemId, draft.id)}
          >
            Remove
          </Button>
        </span>
      </header>
      <ResponseMarkdown text={draft.body} />
    </article>
  );
}

export function LineComments({
  note,
  line,
  reviewId,
  onDraft,
  onCancel,
}: {
  note: LineNote;
  reviewId?: string;
  line: number;
  onDraft(body: string): void;
  onCancel(): void;
}) {
  return (
    <div className="divide-y border-y bg-background font-sans whitespace-normal text-foreground">
      {note.threads.map((thread) => (
        <ThreadConversation key={thread.id} thread={thread} />
      ))}
      {reviewId &&
        note.findings.map((finding) => (
          <AiFindingCard key={finding.id} reviewId={reviewId} finding={finding} />
        ))}
      {note.drafts.map((draft) => (
        <Draft key={draft.id} draft={draft} />
      ))}
      {note.writing && (
        <div className="p-4">
          <WriteBox
            label={`Comment on line ${line}`}
            placeholder="Comment on this line"
            sendLabel="Add to review"
            busyLabel="Adding…"
            failure="Your comment wasn’t added."
            autoFocus
            onSend={onDraft}
            onCancel={onCancel}
          />
        </div>
      )}
    </div>
  );
}
