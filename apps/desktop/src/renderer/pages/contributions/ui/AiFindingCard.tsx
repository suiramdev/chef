import type { AiFinding, AiFindingSeverity, AiFindingState } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import { useState } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { findingPlace, isOpenFinding } from "../lib/ai-review";
import { useItem } from "./item-context";
import { WriteBox } from "./WriteBox";

const severities = {
  blocker: { label: "Blocker", color: "red" },
  major: { label: "Major", color: "amber" },
  minor: { label: "Minor", color: "gray" },
} as const satisfies Record<AiFindingSeverity, { label: string; color: string }>;

const states: Record<AiFindingState, string> = {
  confirmed: "Confirmed",
  unverified: "Unverified",
  dismissed: "Dismissed",
  resolved: "Resolved",
};

function Detail({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h4 className="text-xs font-medium text-muted-foreground">{label}</h4>
      <ResponseMarkdown text={text} />
    </div>
  );
}

export function AiFindingCard({
  reviewId,
  finding,
  selected,
  onSelectedChange,
  onOpenFile,
}: {
  reviewId: string;
  finding: AiFinding;
  selected?: boolean;
  onSelectedChange?(selected: boolean): void;
  onOpenFile?(): void;
}) {
  const { aiReviews, announce } = useItem();
  const [dismissing, setDismissing] = useState(false);
  const severity = severities[finding.severity];
  const open = isOpenFinding(finding);
  const place = findingPlace(finding);

  return (
    <article
      aria-label={`${severity.label}: ${finding.title}`}
      className="flex min-w-0 flex-col gap-3 px-4 py-3 text-sm"
    >
      <header className="flex min-w-0 flex-wrap items-center gap-2">
        {onSelectedChange && (
          <Checkbox
            checked={selected}
            aria-label={`Select ${finding.title}`}
            onCheckedChange={onSelectedChange}
          />
        )}
        <Badge variant="solid" color={severity.color}>
          {severity.label}
        </Badge>
        <h3 className="min-w-0 flex-1 font-medium wrap-break-word">{finding.title}</h3>
        <Badge variant="outline">{states[finding.state]}</Badge>
        {finding.publishedAt && <Badge variant="outline">Published</Badge>}
      </header>
      {onOpenFile ? (
        <Button
          variant="link"
          size="xs"
          className="max-w-full self-start"
          aria-label={`Open ${place}`}
          onClick={onOpenFile}
        >
          <span className="truncate font-mono">{place}</span>
        </Button>
      ) : (
        <span className="sr-only">{place}</span>
      )}
      {finding.dismissedReason !== null && (
        <Detail label="Why it was dismissed" text={finding.dismissedReason} />
      )}
      {open && (
        <>
          <ResponseMarkdown text={finding.problem} />
          <Detail label="Suggestion" text={finding.suggestion} />
          {finding.rule && <Detail label="Repository rule" text={finding.rule} />}
          {finding.evidence && (
            <div className="flex flex-col gap-1">
              <h4 className="text-xs font-medium text-muted-foreground">Evidence</h4>
              <pre className="max-h-64 overflow-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap wrap-break-word">
                {`$ ${finding.evidence.command}\n${finding.evidence.output}`}
              </pre>
            </div>
          )}
          {finding.unverifiedReason && (
            <Detail label="Why it wasn’t checked" text={finding.unverifiedReason} />
          )}
          {dismissing ? (
            <WriteBox
              label={`Why dismiss ${finding.title}`}
              placeholder="Why isn’t this a problem?"
              sendLabel="Dismiss"
              busyLabel="Dismissing…"
              failure="The finding wasn’t dismissed."
              autoFocus
              onCancel={() => setDismissing(false)}
              onSend={async (reason) => {
                await aiReviews.run({
                  type: "dismiss-ai-finding",
                  reviewId,
                  findingId: finding.id,
                  reason,
                });

                announce("Finding dismissed.");
                setDismissing(false);
              }}
            />
          ) : (
            <Button
              variant="ghost"
              size="xs"
              className="self-start"
              aria-label={`Dismiss ${finding.title}`}
              onClick={() => setDismissing(true)}
            >
              Dismiss…
            </Button>
          )}
        </>
      )}
    </article>
  );
}
