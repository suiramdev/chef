import type { AiReview } from "@chef/domain";
import { useState } from "react";

import { useReviewDraftStore, type DraftComment } from "../model/review-drafts";
import type { ReviewFinding } from "../model/use-review-findings";
import { LineFinding } from "./Finding";
import { useItem } from "./item-context";
import { DraftCommentView, LineCommentsView, LineWriteBoxView } from "./LineCommentsView";
import { ThreadConversation, type ThreadEntry } from "./ReviewThread";
import { WriteBox } from "./WriteBox";

export type LineNote = {
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  findings: ReadonlyArray<ReviewFinding>;
  writing: boolean;
};

function Draft({ draft }: { draft: DraftComment }) {
  const { itemId, detail } = useItem();
  const [editing, setEditing] = useState(false);

  if (editing)
    return (
      <LineWriteBoxView>
        <WriteBox
          label="Edit comment"
          placeholder="Comment on this line"
          initialBody={draft.body}
          sendLabel="Save"
          failure="Your comment wasn’t saved."
          autoFocus
          onCancel={() => setEditing(false)}
          onSend={(body) => {
            useReviewDraftStore.getState().commentRewritten(itemId, draft.id, body);
            setEditing(false);
          }}
        />
      </LineWriteBoxView>
    );

  return (
    <DraftCommentView
      author={detail.viewer.name}
      body={draft.body}
      onEdit={() => setEditing(true)}
      onRemove={() => useReviewDraftStore.getState().commentDiscarded(itemId, draft.id)}
    />
  );
}

export function LineComments({
  review,
  note,
  line,
  onDraft,
  onCancel,
}: {
  review: AiReview | undefined;
  note: LineNote;
  line: number;
  onDraft(body: string): void;
  onCancel(): void;
}) {
  return (
    <LineCommentsView>
      {note.threads.map((thread) => (
        <ThreadConversation key={thread.id} thread={thread} />
      ))}
      {note.drafts.map((draft) => (
        <Draft key={draft.id} draft={draft} />
      ))}
      {review &&
        note.findings.map(({ finding, standing }) => (
          <LineFinding key={finding.id} review={review} finding={finding} standing={standing} />
        ))}
      {note.writing && (
        <LineWriteBoxView>
          <WriteBox
            label={`Comment on line ${line}`}
            placeholder="Comment on this line"
            sendLabel="Add to review"
            failure="Your comment wasn’t added."
            autoFocus
            onSend={onDraft}
            onCancel={onCancel}
          />
        </LineWriteBoxView>
      )}
    </LineCommentsView>
  );
}
