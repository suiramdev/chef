import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import { Label } from "@chef/ui/components/label";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@chef/ui/components/popover";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, useState } from "react";

import { userMessage } from "../../../shared/api";
import { useReviewDrafts, useReviewDraftStore } from "../model/review-drafts";
import { useItem, type PullRequestDetail } from "./item-context";

type Verdict = "comment" | "approve" | "request-changes";

const verdicts: ReadonlyArray<{ value: Verdict; label: string; description: string }> = [
  { value: "comment", label: "Comment", description: "Send your remarks without a decision." },
  { value: "approve", label: "Approve", description: "Say this is ready to merge." },
  {
    value: "request-changes",
    label: "Request changes",
    description: "Block merging until these are addressed.",
  },
];

export function FinishReview({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { itemId, detail, tab, act, announce, openTab } = useItem();
  const id = useId();
  const drafts = useReviewDrafts(itemId);
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState("");
  const [chosen, setChosen] = useState<Verdict>("comment");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const own = detail.author !== null && detail.author === detail.viewer.name;
  const verdict = own ? "comment" : chosen;
  const offered = own ? verdicts.slice(0, 1) : verdicts;
  const empty = verdict !== "approve" && drafts.length === 0 && !summary.trim();
  const [draftCommit, ...otherCommits] = new Set(drafts.map((draft) => draft.headCommit));
  const outdated = drafts.some((draft) => draft.headCommit !== pullRequest.headCommit);
  const awaited = pullRequest.reviewers.some(
    (reviewer) => reviewer.name === detail.viewer.name && reviewer.state === "waiting",
  );

  async function send() {
    if (sending || empty) return;
    setSending(true);
    setError(undefined);

    try {
      await act({
        type: "review",
        verdict,
        body: summary,
        headCommit: draftCommit && otherCommits.length === 0 ? draftCommit : pullRequest.headCommit,
        comments: drafts.map(({ path, originalPath, line, otherLine, side, body }) => ({
          path,
          originalPath,
          line,
          otherLine,
          side,
          body,
        })),
      });

      useReviewDraftStore.getState().reviewSent(itemId, new Set(drafts.map((draft) => draft.id)));

      announce("Review sent.");
      setSummary("");
      setChosen("comment");
      setOpen(false);
    } catch (failure) {
      setError(`Your review wasn’t sent. ${userMessage(failure)}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (sending) return;
        if (next && tab !== "files" && drafts.length === 0) return openTab("files");
        setOpen(next);
      }}
    >
      <PopoverTrigger
        render={<Button variant={awaited || drafts.length > 0 ? "default" : "outline"} />}
      >
        {drafts.length > 0 ? `Finish review (${drafts.length})` : "Review changes"}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96">
        <PopoverTitle>Finish your review</PopoverTitle>
        <form
          aria-label="Finish your review"
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Textarea
            aria-label="Summary"
            placeholder={own || verdict === "comment" ? "Summary" : "Summary (optional)"}
            value={summary}
            disabled={sending}
            onChange={(event) => setSummary(event.target.value)}
          />
          <RadioGroup
            aria-label="Decision"
            value={verdict}
            disabled={sending}
            onValueChange={(value) =>
              setChosen(verdicts.find((item) => item.value === value)?.value ?? "comment")
            }
          >
            {offered.map((item) => (
              <div key={item.value} className="flex items-start gap-3 py-1">
                <RadioGroupItem
                  id={`${id}-${item.value}`}
                  value={item.value}
                  aria-describedby={`${id}-${item.value}-help`}
                />
                <span className="flex flex-col gap-1">
                  <Label htmlFor={`${id}-${item.value}`}>{item.label}</Label>
                  <span id={`${id}-${item.value}-help`} className="text-xs text-muted-foreground">
                    {item.description}
                  </span>
                </span>
              </div>
            ))}
          </RadioGroup>
          {outdated && (
            <p className="text-xs text-pretty text-diff-modified-foreground">
              New commits arrived since you wrote some of these comments. Check their lines first.
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs text-muted-foreground">
              {drafts.length > 0
                ? `${plural(drafts.length, "comment")} will be sent`
                : empty
                  ? "Write a summary or comment on a line"
                  : ""}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={sending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={sending || empty}>
              {sending && <Spinner data-icon="inline-start" aria-hidden />}
              {sending ? "Sending…" : error ? "Try again" : "Send review"}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
