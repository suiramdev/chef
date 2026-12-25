import {
  aiReviewNoteLimit,
  botAvailableIn,
  type AiReview,
  type ForgeItemTarget,
} from "@chef/domain";
import { Alert, AlertDescription } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Label } from "@chef/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { useId, useState } from "react";

import { localServerId, serverOf, useDesktopState, userMessage } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { bySeverity, isOpenFinding } from "../lib/ai-review";
import { fixFindingsPrompt } from "../lib/prompts";
import { useStartMission } from "../model/use-start-mission";
import { AiFindingCard } from "./AiFindingCard";
import { useItem, type PullRequestDetail } from "./item-context";
import { Ago, itemNoun } from "./item-parts";
import { PublishAiReview } from "./PublishAiReview";
import { HandOff } from "./StartMission";

const reviewerName = "Reviewer";

function StartForm({
  target,
  again,
  onDone,
}: {
  target: ForgeItemTarget;
  again: boolean;
  onDone?(): void;
}) {
  const { detail, aiReviews, announce } = useItem();
  const { view } = useDesktopState();
  const id = useId();
  const [chosen, setChosen] = useState<string>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const snapshot = view.status === "ready" ? view.snapshot : undefined;
  const agents = (snapshot?.bots ?? []).filter(
    (bot) => serverOf(bot.id) === localServerId && botAvailableIn(bot, detail.projectId),
  );

  const agent =
    agents.find((bot) => bot.id === chosen) ??
    agents.find((bot) => bot.name === reviewerName) ??
    agents.find((bot) => bot.id === snapshot?.defaultBotId) ??
    agents[0];

  async function start() {
    if (busy) return;
    setBusy(true);
    setError(undefined);

    try {
      await aiReviews.run({
        type: "start-ai-review",
        item: target,
        botId: agent?.id ?? null,
        note,
        again,
      });

      announce("AI review started.");
      onDone?.();
    } catch (failure) {
      setError(`The AI review didn’t start. ${userMessage(failure)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      aria-label="Start an AI review"
      className="flex max-w-xl flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      {agents.length > 0 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-agent`}>Agent</Label>
          <Select
            items={agents.map((bot) => ({ value: bot.id, label: bot.name }))}
            value={agent?.id ?? null}
            disabled={busy}
            onValueChange={(value) => setChosen(value ?? undefined)}
          >
            <SelectTrigger id={`${id}-agent`} className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {agents.map((bot) => (
                <SelectItem key={bot.id} value={bot.id}>
                  {bot.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-note`}>Note (optional)</Label>
        <Textarea
          id={`${id}-note`}
          placeholder="What should the agent look at first?"
          maxLength={aiReviewNoteLimit}
          value={note}
          disabled={busy}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          {busy ? "Starting…" : again ? "Run again" : "Start AI review"}
        </Button>
        {onDone && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function Running({ review }: { review: AiReview }) {
  const { aiReviews } = useItem();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { approval } = review;

  async function send(command: Parameters<typeof aiReviews.run>[0]) {
    if (busy) return;
    setBusy(true);
    setError(undefined);

    try {
      await aiReviews.run(command);
    } catch (failure) {
      setError(userMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const answer = (decision: "allow" | "deny") => {
    if (approval)
      void send({
        type: "answer-ai-review",
        reviewId: review.id,
        approvalId: approval.id,
        decision,
      });
  };

  return (
    <section
      aria-label="AI review in progress"
      className="flex min-w-0 flex-col gap-3 rounded-xl border px-4 py-3 text-sm"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Spinner aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col">
          <p role="status" className="font-medium">{`${review.agent.name} is reviewing…`}</p>
          <p className="truncate text-xs text-muted-foreground">{review.activity ?? "Working"}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void send({ type: "stop-ai-review", reviewId: review.id })}
        >
          Stop
        </Button>
      </div>
      {approval && (
        <div
          role="group"
          aria-label="Approval needed"
          className="flex min-w-0 flex-col gap-2 border-t pt-3"
        >
          <p className="font-medium">{`${review.agent.name} wants to use ${approval.toolName}`}</p>
          <pre className="max-h-40 overflow-auto rounded-lg border p-3 font-mono text-xs whitespace-pre-wrap wrap-break-word">
            {approval.detail}
          </pre>
          {approval.reason && <p className="text-muted-foreground">{approval.reason}</p>}
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => answer("allow")}>
              Allow once
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => answer("deny")}>
              Deny
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

function Findings({
  target,
  review,
  headCommit,
}: {
  target: ForgeItemTarget;
  review: AiReview;
  headCommit: string;
}) {
  const { detail, openTab } = useItem();
  const start = useStartMission(detail);
  const [deselected, setDeselected] = useState<ReadonlySet<string>>(new Set());
  const [publishing, setPublishing] = useState(false);
  const findings = bySeverity(review.findings);
  const open = findings.filter(isOpenFinding);
  const closed = findings.filter((finding) => !isOpenFinding(finding));
  const selected = open.filter(({ id }) => !deselected.has(id));
  const publishable = selected.filter(({ publishedAt }) => publishedAt === null);
  const prompt = fixFindingsPrompt(detail, review.headCommit, selected);
  const canPublish = detail.viewer.canComment && detail.state === "open";

  function select(id: string, value: boolean) {
    setDeselected((previous) => {
      const next = new Set(previous);

      if (value) next.delete(id);
      else next.add(id);

      return next;
    });
  }

  return (
    <>
      {open.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open findings.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <p className="flex-1 text-sm text-muted-foreground tabular-nums">
              {`${selected.length} of ${plural(open.length, "finding")} selected`}
            </p>
            {start && (
              <Button
                variant="outline"
                size="sm"
                disabled={selected.length === 0}
                onClick={() => start(prompt)}
              >
                Fix in a mission
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="outline" size="sm" disabled={selected.length === 0}>
                    Send to an agent
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-48">
                <HandOff prompt={prompt} />
              </DropdownMenuContent>
            </DropdownMenu>
            {canPublish && (
              <Button
                size="sm"
                disabled={publishable.length === 0}
                onClick={() => setPublishing(true)}
              >
                Publish…
              </Button>
            )}
          </div>
          <ul
            aria-label="AI review findings"
            className="flex min-w-0 flex-col divide-y rounded-xl border"
          >
            {open.map((finding) => (
              <li key={finding.id}>
                <AiFindingCard
                  reviewId={review.id}
                  finding={finding}
                  selected={!deselected.has(finding.id)}
                  onSelectedChange={(value) => select(finding.id, value)}
                  onOpenFile={() => openTab("files", finding.path)}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {closed.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-sm font-medium">Dismissed and resolved</h3>
          <ul
            aria-label="Dismissed and resolved findings"
            className="flex min-w-0 flex-col divide-y rounded-xl border"
          >
            {closed.map((finding) => (
              <li key={finding.id}>
                <AiFindingCard
                  reviewId={review.id}
                  finding={finding}
                  onOpenFile={() => openTab("files", finding.path)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <PublishAiReview
        target={target}
        review={review}
        findings={publishable}
        headCommit={headCommit}
        open={publishing}
        onOpenChange={setPublishing}
      />
    </>
  );
}

function Completed({
  target,
  review,
  headCommit,
  running,
}: {
  target: ForgeItemTarget;
  review: AiReview;
  headCommit: string;
  running: boolean;
}) {
  const { detail, now } = useItem();
  const [restarting, setRestarting] = useState(false);
  const outdated = review.headCommit !== headCommit;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section aria-label="AI review result" className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
          <h2 className="font-medium">
            {review.result?.verdict === "no-findings"
              ? "No problems found"
              : plural(review.findings.filter(isOpenFinding).length, "open finding")}
          </h2>
          <span className="text-muted-foreground">
            {`by ${review.agent.name} on ${review.headCommit.slice(0, 7)}`}
          </span>
          <Ago timestamp={review.endedAt ?? review.createdAt} now={now} verb="finished" />
          {outdated && (
            <Badge variant="solid" color="amber">
              Out of date
            </Badge>
          )}
          {detail.state === "open" && !running && !restarting && (
            <Button
              variant="outline"
              size="sm"
              className="ms-auto"
              onClick={() => setRestarting(true)}
            >
              Run again…
            </Button>
          )}
        </div>
        {outdated && (
          <p className="text-sm text-muted-foreground">
            New commits arrived after this AI review. Its lines may have moved.
          </p>
        )}
        {!review.runsCommands && (
          <p className="text-sm text-muted-foreground">
            This change comes from a fork, so the agent read its code without running it.
          </p>
        )}
        {review.result && <ResponseMarkdown text={review.result.summary} />}
        {restarting && !running && (
          <StartForm target={target} again onDone={() => setRestarting(false)} />
        )}
      </section>
      <Findings key={review.id} target={target} review={review} headCommit={headCommit} />
    </div>
  );
}

export function AiReviewTab({
  target,
  pullRequest,
}: {
  target: ForgeItemTarget;
  pullRequest: PullRequestDetail;
}) {
  const { detail, aiReviews } = useItem();
  const { reviews, loading, error } = aiReviews;
  const [latest] = reviews;
  const completed = reviews.find(({ status }) => status === "completed");
  const running = latest?.status === "running";

  if (loading)
    return (
      <div role="status" className="flex flex-col gap-3">
        <span className="sr-only">Loading the AI review…</span>
        <Skeleton className="h-24" />
      </div>
    );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{`Couldn’t load the AI review. ${error}`}</AlertDescription>
        </Alert>
      )}
      {latest && running && <Running review={latest} />}
      {latest && (latest.status === "failed" || latest.status === "stopped") && (
        <Alert variant={latest.status === "failed" ? "destructive" : "default"} role="alert">
          <AlertDescription>{latest.message ?? "The AI review ended early."}</AlertDescription>
        </Alert>
      )}
      {completed ? (
        <Completed
          target={target}
          review={completed}
          headCommit={pullRequest.headCommit}
          running={running}
        />
      ) : (
        !running && (
          <>
            <p className="max-w-xl text-sm text-pretty text-muted-foreground">
              {detail.state === "open"
                ? `An agent reads this ${itemNoun(detail)} in its own checkout, checks what it can and lists the problems it finds. Nothing is published until you choose to.`
                : `This ${itemNoun(detail)} is no longer open, so it can’t have an AI review.`}
            </p>
            {detail.state === "open" && <StartForm target={target} again={false} />}
          </>
        )
      )}
    </div>
  );
}
