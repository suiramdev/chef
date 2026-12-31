import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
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
  own,
  comments,
  outdated,
  summary,
  verdict,
  empty,
  sending,
  error,
  onSummaryChange,
  onVerdictChange,
  onSend,
  onCancel,
}: {
  own: boolean;
  comments: number;
  outdated: boolean;
  summary: string;
  verdict: Verdict;
  empty: boolean;
  sending: boolean;
  error?: string;
  onSummaryChange(summary: string): void;
  onVerdictChange(verdict: Verdict): void;
  onSend(): void;
  onCancel(): void;
}) {
  const id = useId();
  const offered = own ? verdicts.slice(0, 1) : verdicts;

  return (
    <form
      aria-label="Finish your review"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <h2 className="weight-semibold">Finish your review</h2>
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
              <span id={`${id}-${item.value}-help`} className="text-caption text-muted-foreground">
                {item.description}
              </span>
            </span>
          </div>
        ))}
      </RadioGroup>
      {outdated && (
        <p className="text-caption text-pretty text-diff-modified-foreground">
          New commits arrived since you wrote some of these comments. Check their lines first.
        </p>
      )}
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <span className="flex-1 text-caption text-muted-foreground">
          {comments > 0
            ? `${plural(comments, "comment")} will be sent`
            : empty
              ? "Write a summary or comment on a line"
              : ""}
        </span>
        <Button type="button" variant="ghost" size="sm" disabled={sending} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={empty} loading={sending}>
          {error ? "Try again" : "Send review"}
        </Button>
      </div>
    </form>
  );
}
