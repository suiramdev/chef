import { Button } from "@chef/ui/components/button";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, useState } from "react";

export function RuleProposalCardView({
  rule,
  limit,
  answerable,
  answering,
  onSave,
  onRefuse,
}: {
  rule: string;
  limit: number;
  answerable: boolean;
  answering?: "save" | "refuse";
  onSave(rule: string): void;
  onRefuse(): void;
}) {
  const titleId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const busy = answering !== undefined;

  const cancel = () => {
    setDraft(null);
    setCancelled(true);
  };

  return (
    <section
      aria-labelledby={titleId}
      data-slot="rule-proposal"
      className="flex min-w-0 flex-col gap-2 py-1"
    >
      <h3 id={titleId} className="text-body weight-semibold">
        Remember this for next time?
      </h3>
      {draft === null ? (
        <p className="text-body wrap-anywhere text-muted-foreground">{rule}</p>
      ) : (
        <Textarea
          aria-label="Rule"
          autoFocus
          className="w-lg max-w-full"
          maxLength={limit}
          disabled={busy}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
            event.stopPropagation();
            cancel();
          }}
        />
      )}
      {answerable && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            loading={answering === "save"}
            disabled={busy || draft?.trim() === ""}
            onClick={() => onSave(draft ?? rule)}
          >
            Save rule
          </Button>
          {draft === null ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                autoFocus={cancelled}
                disabled={busy}
                onClick={() => setDraft(rule)}
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={answering === "refuse"}
                disabled={busy}
                onClick={onRefuse}
              >
                No thanks
              </Button>
            </>
          ) : (
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={cancel}>
              Cancel
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
