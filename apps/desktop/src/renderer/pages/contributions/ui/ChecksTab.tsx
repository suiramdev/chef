import { formatDuration } from "@chef/client-runtime/duration";
import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { fixChecksPrompt } from "@chef/client-runtime/forge-item-prompts";
import { overallCheck } from "@chef/client-runtime/merge-lines";
import type { ForgeItemTarget, PullRequestCheck } from "@chef/domain";
import { Alert, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { CheckStateIcon, checkStateLabels } from "../../../shared/ui/check-state";
import { useStartMission } from "../model/use-start-mission";
import { useItem, type PullRequestDetail } from "./item-context";

type Log =
  | { status: "loading" }
  | { status: "ready"; text: string | null }
  | { status: "error"; message: string };

const terminalCodes = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");

function CheckLog({ target, url, name }: { target: ForgeItemTarget; url: string; name: string }) {
  const [log, setLog] = useState<Log>({ status: "loading" });

  useEffect(() => {
    let current = true;

    desktop.forgeCheckLog(target, url).then(
      (text) => {
        if (current) setLog({ status: "ready", text });
      },
      (failure) => {
        if (current) setLog({ status: "error", message: userMessage(failure) });
      },
    );

    return () => {
      current = false;
    };
  }, [target, url]);

  if (log.status === "loading")
    return (
      <div role="status" className="flex flex-col gap-2 bg-muted/60 px-10 py-4">
        <span className="sr-only">{`Loading the log of ${name}…`}</span>
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-3 w-1/2" />
      </div>
    );

  if (log.status === "error" || !log.text)
    return (
      <p
        role={log.status === "error" ? "alert" : undefined}
        className="bg-muted/60 px-10 py-4 text-xs text-muted-foreground"
      >
        {log.status === "error" ? log.message : "There’s no log to show here."}
      </p>
    );

  return (
    <div className="bg-muted/60">
      <ScrollArea
        className="flex max-h-80 flex-col"
        focusRing="inset"
        viewportProps={{ tabIndex: 0, role: "region", "aria-label": `Log of ${name}` }}
      >
        <pre className="px-10 py-4 font-mono text-xs leading-relaxed wrap-break-word whitespace-pre-wrap">
          {log.text.replace(terminalCodes, "")}
        </pre>
      </ScrollArea>
    </div>
  );
}

function CheckRow({
  check,
  target,
  initiallyOpen,
  onFix,
}: {
  check: PullRequestCheck;
  target: ForgeItemTarget;
  initiallyOpen: boolean;
  onFix: (() => void) | undefined;
}) {
  const id = useId();
  const [open, setOpen] = useState(initiallyOpen);
  const failed = check.state === "failure";
  const meta = (
    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {check.seconds === undefined ? checkStateLabels[check.state] : formatDuration(check.seconds)}
    </span>
  );

  const name = (
    <>
      <CheckStateIcon state={check.state} />
      <span className="min-w-0 truncate text-sm font-medium">{check.name}</span>
      <span className="sr-only">{checkStateLabels[check.state]}</span>
    </>
  );

  if (!failed)
    return (
      <li className="flex min-w-0 items-center gap-2.5 px-4 py-2.5">
        {check.url ? (
          <a
            href={check.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-1 items-center gap-2.5 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {name}
          </a>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-2.5">{name}</span>
        )}
        {meta}
      </li>
    );

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 px-4 py-2.5 text-start outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2.5">{name}</span>
        {meta}
        <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <div id={id} hidden={!open}>
        {open && check.url && <CheckLog target={target} url={check.url} name={check.name} />}
        <div className="flex flex-wrap items-center gap-2 px-10 py-3">
          {onFix && (
            <Button variant="outline" size="sm" onClick={onFix}>
              Fix in a mission
            </Button>
          )}
          {check.url && (
            <Button
              variant="ghost"
              size="sm"
              render={<a href={check.url} target="_blank" rel="noopener noreferrer" />}
            >
              <IconArrowUpRight aria-hidden="true" data-icon="inline-start" />
              Full log
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

export function ChecksTab({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { detail, act, announce } = useItem();
  const start = useStartMission(detail);
  const [retrying, setRetrying] = useState(false);
  const { checks, pipeline, headCommit } = pullRequest;
  const { provider, hostname, repository, kind, number } = detail;
  const target = useMemo(
    () => forgeItemTarget({ provider, hostname, repository, kind, number }),
    [provider, hostname, repository, kind, number],
  );

  if (checks.length === 0)
    return (
      <Alert role="note">
        <AlertDescription>No checks reported for this commit.</AlertDescription>
      </Alert>
    );

  const failed = checks.filter((check) => check.state === "failure");
  const stages = [...Map.groupBy(checks, (check) => check.stage ?? "")];
  const title = pipeline ? `Pipeline ${pipeline.id}` : "Checks";

  async function retry() {
    setRetrying(true);

    try {
      await act({ type: "retry-checks" });
      announce("The failed jobs are running again.");
    } catch (failure) {
      toast.error("Couldn’t run the failed jobs again", { description: userMessage(failure) });
    } finally {
      setRetrying(false);
    }
  }

  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
          <span className="font-semibold">
            {pipeline?.url ? (
              <a
                href={pipeline.url}
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 hover:underline"
              >
                {title}
              </a>
            ) : (
              title
            )}
          </span>
          <span className="text-muted-foreground">
            {"on "}
            <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">
              {headCommit.slice(0, 7)}
            </code>
            {` · ${checkStateLabels[overallCheck(checks)].toLowerCase()}`}
          </span>
        </h2>
        {failed.length > 0 && detail.viewer.canWrite && (
          <Button variant="outline" size="sm" disabled={retrying} onClick={() => void retry()}>
            {retrying ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <IconRegenerate aria-hidden="true" data-icon="inline-start" />
            )}
            Run failed jobs again
          </Button>
        )}
      </div>
      {stages.map(([stage, jobs]) => (
        <div key={stage} className="flex flex-col gap-2">
          {stage && (
            <h3 className="text-xs font-medium text-muted-foreground first-letter:uppercase">
              {stage}
            </h3>
          )}
          <ul aria-label={stage || title} className="divide-y overflow-hidden rounded-xl border">
            {jobs.map((check, index) => (
              <CheckRow
                key={`${index}:${check.name}`}
                check={check}
                target={target}
                initiallyOpen={check === failed[0]}
                onFix={start ? () => start(fixChecksPrompt(detail, [check.name])) : undefined}
              />
            ))}
          </ul>
        </div>
      ))}
      {start && failed.length > 1 && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() =>
            start(
              fixChecksPrompt(
                detail,
                failed.map((check) => check.name),
              ),
            )
          }
        >
          {`Fix all ${failed.length} in a mission`}
        </Button>
      )}
    </section>
  );
}
