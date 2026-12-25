import type { AiFinding, AiReview, ForgeItemTarget } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Label } from "@chef/ui/components/label";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, useMemo, useState } from "react";

import { userMessage } from "../../../shared/api";
import { forgeCopy } from "../../../shared/lib/forge-copy";
import { plural } from "../../../shared/lib/plural";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { aiReviewPublication, type AiReviewPublication } from "../lib/ai-review";
import { useItemFiles } from "../model/use-item-files";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";

function Preview({
  review,
  findings,
  publication,
  onDone,
}: {
  review: AiReview;
  findings: ReadonlyArray<AiFinding>;
  publication: AiReviewPublication;
  onDone(): void;
}) {
  const { detail, aiReviews, announce, refresh } = useItem();
  const id = useId();
  const [body, setBody] = useState(publication.body);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const { comments } = publication;
  const empty = !body.trim() && comments.length === 0;

  async function publish() {
    if (sending || empty) return;
    setSending(true);
    setError(undefined);

    try {
      await aiReviews.run({
        type: "publish-ai-review",
        reviewId: review.id,
        findingIds: findings.map((finding) => finding.id),
        body,
        comments,
      });

      announce("AI review published.");
      void refresh();
      onDone();
    } catch (failure) {
      setError(`The AI review wasn’t published. ${userMessage(failure)}`);
      setSending(false);
    }
  }

  return (
    <form
      aria-label="Publish AI review"
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void publish();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>Message</Label>
        <Textarea
          id={id}
          rows={8}
          value={body}
          disabled={sending}
          onChange={(event) => setBody(event.target.value)}
        />
      </div>
      {comments.length > 0 && (
        <section aria-label="Line comments" className="flex min-w-0 flex-col gap-2">
          <h3 className="text-sm font-medium">{plural(comments.length, "line comment")}</h3>
          <ul className="flex max-h-72 min-w-0 flex-col divide-y overflow-y-auto rounded-xl border">
            {comments.map((comment) => (
              <li
                key={`${comment.path}:${comment.line}:${comment.body}`}
                className="flex min-w-0 flex-col gap-2 px-4 py-3 text-sm"
              >
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {`${comment.path}:${comment.line}`}
                </span>
                <ResponseMarkdown text={comment.body} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={sending} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={sending || empty}>
          {sending && <Spinner data-icon="inline-start" aria-hidden />}
          {sending
            ? "Publishing…"
            : error
              ? "Try again"
              : `Publish to ${forgeCopy(detail.provider).name}`}
        </Button>
      </DialogFooter>
    </form>
  );
}

function Composer({
  target,
  review,
  findings,
  headCommit,
  onDone,
}: {
  target: ForgeItemTarget;
  review: AiReview;
  findings: ReadonlyArray<AiFinding>;
  headCommit: string;
  onDone(): void;
}) {
  const { load, retry } = useItemFiles(target, headCommit);
  const { files } = load;
  const [chosen] = useState(findings);
  const publication = useMemo(
    () =>
      files && aiReviewPublication(review, chosen, review.headCommit === headCommit ? files : []),
    [review, chosen, files, headCommit],
  );

  if (publication)
    return <Preview review={review} findings={chosen} publication={publication} onDone={onDone} />;

  return load.error ? (
    <div role="alert" className="flex items-center justify-between gap-3 text-sm">
      <span className="text-destructive">{`Couldn’t load the changed files. ${load.error}`}</span>
      <Button variant="outline" size="sm" onClick={retry}>
        Retry
      </Button>
    </div>
  ) : (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Spinner aria-hidden />
      Loading the changed files…
    </p>
  );
}

export function PublishAiReview({
  target,
  review,
  findings,
  headCommit,
  open,
  onOpenChange,
}: {
  target: ForgeItemTarget;
  review: AiReview;
  findings: ReadonlyArray<AiFinding>;
  headCommit: string;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { detail } = useItem();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Publish AI review</DialogTitle>
          <DialogDescription>
            {`This is exactly what will appear on the ${itemNoun(detail)}, from ${detail.viewer.name}. It’s sent as a comment: it never approves or blocks merging.`}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <Composer
            target={target}
            review={review}
            findings={findings}
            headCommit={headCommit}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
