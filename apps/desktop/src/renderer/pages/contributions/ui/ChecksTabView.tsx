import { formatDuration } from "@chef/client-runtime/duration";
import { Alert, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { useId, useState, type ReactNode } from "react";

import { CheckStateIcon, checkStateLabels } from "../../../shared/ui/check-state";

type CheckState = keyof typeof checkStateLabels;

const terminalCodes = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");

export function LoadingLogView({ name }: { name: string }) {
  return (
    <div role="status" className="flex flex-col gap-2 bg-muted/60 px-10 py-4">
      <span className="sr-only">{`Loading the log of ${name}…`}</span>
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
    </div>
  );
}

export function CheckLogView({
  name,
  text,
  error,
}: {
  name: string;
  text: string | null;
  error?: string;
}) {
  if (error !== undefined || !text)
    return (
      <p
        role={error === undefined ? undefined : "alert"}
        className="bg-muted/60 px-10 py-4 text-xs text-muted-foreground"
      >
        {error ?? "There’s no log to show here."}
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
          {text.replace(terminalCodes, "")}
        </pre>
      </ScrollArea>
    </div>
  );
}

export function CheckRowView({
  name,
  state,
  seconds,
  url,
  initiallyOpen = false,
  log,
  onFix,
}: {
  name: string;
  state: CheckState;
  seconds?: number;
  url: string | null;
  initiallyOpen?: boolean;
  log?: ReactNode;
  onFix?(): void;
}) {
  const id = useId();
  const [open, setOpen] = useState(initiallyOpen);
  const meta = (
    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {seconds === undefined ? checkStateLabels[state] : formatDuration(seconds)}
    </span>
  );

  const title = (
    <>
      <CheckStateIcon state={state} />
      <span className="min-w-0 truncate text-sm font-medium">{name}</span>
      <span className="sr-only">{checkStateLabels[state]}</span>
    </>
  );

  if (state !== "failure")
    return (
      <li className="flex min-w-0 items-center gap-2.5 px-4 py-2.5">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 flex-1 items-center gap-2.5 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {title}
          </a>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-2.5">{title}</span>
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
        <span className="flex min-w-0 flex-1 items-center gap-2.5">{title}</span>
        {meta}
        <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <div id={id} hidden={!open}>
        {open && log}
        <div className="flex flex-wrap items-center gap-2 px-10 py-3">
          {onFix && (
            <Button variant="outline" size="sm" onClick={onFix}>
              Fix in a mission
            </Button>
          )}
          {url && (
            <Button
              variant="ghost"
              size="sm"
              render={<a href={url} target="_blank" rel="noopener noreferrer" />}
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

export function StageView({
  stage,
  title,
  children,
}: {
  stage: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {stage && (
        <h3 className="text-xs font-medium text-muted-foreground first-letter:uppercase">
          {stage}
        </h3>
      )}
      <ul aria-label={stage || title} className="divide-y overflow-hidden rounded-xl border">
        {children}
      </ul>
    </div>
  );
}

export function NoChecksView() {
  return (
    <Alert role="note">
      <AlertDescription>No checks reported for this commit.</AlertDescription>
    </Alert>
  );
}

export function ChecksTabView({
  title,
  url,
  commit,
  state,
  failed,
  retrying = false,
  children,
  onRetry,
  onFixAll,
}: {
  title: string;
  url?: string | null;
  commit: string;
  state: CheckState;
  failed: number;
  retrying?: boolean;
  children: ReactNode;
  onRetry?(): void;
  onFixAll?(): void;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
          <span className="font-semibold">
            {url ? (
              <a
                href={url}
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
            <code className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">{commit}</code>
            {` · ${checkStateLabels[state].toLowerCase()}`}
          </span>
        </h2>
        {failed > 0 && onRetry && (
          <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
            {retrying ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <IconRegenerate aria-hidden="true" data-icon="inline-start" />
            )}
            Run failed jobs again
          </Button>
        )}
      </div>
      {children}
      {onFixAll && failed > 1 && (
        <Button variant="outline" size="sm" className="self-start" onClick={onFixAll}>
          {`Fix all ${failed} in a mission`}
        </Button>
      )}
    </section>
  );
}
