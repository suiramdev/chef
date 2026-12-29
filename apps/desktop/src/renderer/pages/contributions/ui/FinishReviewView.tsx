import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import { Label } from "@chef/ui/components/label";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@chef/ui/components/popover";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { useId } from "react";

export type Verdict = "comment" | "approve" | "request-changes";

const verdicts: ReadonlyArray<{ value: Verdict; label: string; description: string }> = [
  { value: "comment", label: "Comment", description: "Send your remarks without a decision." },
  { value: "approve", label: "Approve", description: "Say this is ready to merge." },
  {
    value: "request-changes",
    label: "Request changes",
    description: "Block merging until these are addressed.",
  },
];

export function FinishReviewView({
  open,
  own,
  awaited,
  comments,
  outdated,
  summary,
  verdict,
  empty,
  sending,
  error,
  onOpenChange,
  onSummaryChange,
  onVerdictChange,
  onSend,
  onCancel,
}: {
  open: boolean;
  own: boolean;
  awaited: boolean;
  comments: number;
  outdated: boolean;
  summary: string;
  verdict: Verdict;
  empty: boolean;
  sending: boolean;
  error?: string;
  onOpenChange(open: boolean): void;
  onSummaryChange(summary: string): void;
  onVerdictChange(verdict: Verdict): void;
  onSend(): void;
  onCancel(): void;
}) {
  const id = useId();
  const offered = own ? verdicts.slice(0, 1) : verdicts;

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<Button variant={awaited || comments > 0 ? "default" : "outline"} />}>
        {comments > 0 ? `Finish review (${comments})` : "Review changes"}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96">
        <PopoverTitle>Finish your review</PopoverTitle>
        <form
          aria-label="Finish your review"
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSend();
          }}
        >
          <Textarea
            aria-label="Summary"
            placeholder={own || verdict === "comment" ? "Summary" : "Summary (optional)"}
            value={summary}
            disabled={sending}
            onChange={(event) => onSummaryChange(event.target.value)}
          />
          <RadioGroup
            aria-label="Decision"
            value={verdict}
            disabled={sending}
            onValueChange={(value) =>
              onVerdictChange(verdicts.find((item) => item.value === value)?.value ?? "comment")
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
              {comments > 0
                ? `${plural(comments, "comment")} will be sent`
                : empty
                  ? "Write a summary or comment on a line"
                  : ""}
            </span>
            <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={onCancel}>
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
