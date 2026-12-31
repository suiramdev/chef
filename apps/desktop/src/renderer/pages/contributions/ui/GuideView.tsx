import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Label } from "@chef/ui/components/label";
import { Skeleton } from "@chef/ui/components/skeleton";
import { LoadingText } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconBookOpen } from "@pixilui/icons/react/book-open";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconDone } from "@pixilui/icons/react/done";
import { IconMore } from "@pixilui/icons/react/more";
import { useId, type ReactNode, type Ref } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { CommitView } from "./AiReviewCardView";
import { PrivateNoteView } from "./FindingView";
import { Ago, LineCounts } from "./item-parts";

export function GuideHeaderView({
  commit,
  timestamp,
  now,
  outdated,
  children,
  onAgain,
}: {
  commit: string;
  timestamp: string | null;
  now: number;
  outdated: boolean;
  children?: ReactNode;
  onAgain?(): void;
}) {
  return (
    <header className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
        <IconBookOpen aria-hidden="true" className="size-4 shrink-0" />
        <span className="weight-semibold text-foreground">Guide</span>
        <span>written for</span>
        <CommitView commit={commit} />
        {timestamp && <Ago timestamp={timestamp} now={now} />}
        {outdated && (
          <Badge variant="solid" color="amber">
            Out of date
          </Badge>
        )}
        <span className="ms-auto">
          <PrivateNoteView />
        </span>
        {onAgain && (
          <DropdownMenu>
            <WithTooltip label="More actions for the guide">
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-xs" aria-label="More actions for the guide" />
                }
              >
                <IconMore aria-hidden="true" />
              </DropdownMenuTrigger>
            </WithTooltip>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={onAgain}>Write it again…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {children}
    </header>
  );
}

export function GuideNoticeView({
  busy = false,
  problem = false,
  action,
  acting = false,
  children,
  onAction,
}: {
  busy?: boolean;
  problem?: boolean;
  action?: string;
  acting?: boolean;
  children: string;
  onAction?(): void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-container border px-4 py-2.5 text-body">
      <p
        role={problem ? "alert" : "status"}
        className={`min-w-0 ${problem ? "text-destructive" : ""}`}
      >
        {busy ? <LoadingText>{children}</LoadingText> : children}
      </p>
      {action && (
        <Button variant="outline" size="sm" loading={acting} onClick={onAction}>
          {action}
        </Button>
      )}
    </div>
  );
}

export function GuideLoadingView() {
  return (
    <div role="status" className="flex flex-col gap-3">
      <span className="sr-only">Loading the guide…</span>
      <Skeleton className="h-6 w-64" />
      <Skeleton className="h-32" />
    </div>
  );
}

export function GuideStepView({
  number,
  title,
  files,
  read = false,
  waiting = false,
  current = false,
  children,
  onShow,
}: {
  number: number;
  title: string;
  files?: string;
  read?: boolean;
  waiting?: boolean;
  current?: boolean;
  children?: ReactNode;
  onShow(): void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={current || undefined}
        disabled={waiting}
        className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-control px-2 py-1.5 text-start text-body hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-[current=true]:bg-active"
        onClick={onShow}
      >
        <span className="mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full border text-micro tabular-nums">
          {read ? (
            <IconDone aria-hidden="true" className="size-3 text-diff-added-foreground" />
          ) : (
            number
          )}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className={`wrap-break-word ${read ? "text-muted-foreground" : ""}`}>
            {title}
            {read && <span className="sr-only"> (read)</span>}
          </span>
          {files && <span className="truncate text-caption text-muted-foreground">{files}</span>}
        </span>
      </button>
      {children && <ul className="flex flex-col pb-1 ps-4">{children}</ul>}
    </li>
  );
}

export function GuideMenuView({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
        Sections
        <span className="text-muted-foreground tabular-nums">{caption}</span>
        <IconDisclosure aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function GuideMenuItemView({
  number,
  title,
  read = false,
  waiting = false,
  onShow,
}: {
  number: number;
  title: string;
  read?: boolean;
  waiting?: boolean;
  onShow(): void;
}) {
  return (
    <DropdownMenuItem disabled={waiting} onClick={onShow}>
      <span className="min-w-0 flex-1 truncate">{`${number}. ${title}`}</span>
      {read && <IconDone aria-label="Read" className="text-diff-added-foreground" />}
    </DropdownMenuItem>
  );
}

export function GuideSectionView({
  id,
  number,
  title,
  read,
  children,
  onReadChange,
}: {
  id: string;
  number: number;
  title: string;
  read?: boolean;
  children: ReactNode;
  onReadChange?(read: boolean): void;
}) {
  const field = useId();

  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={`${field}-title`}
      className="flex min-w-0 scroll-mt-4 flex-col gap-4 pt-3 pb-6 outline-none"
    >
      <div className="flex min-w-0 items-start justify-between gap-4">
        <h2 id={`${field}-title`} className="min-w-0 text-title weight-semibold wrap-break-word">
          {`${number}. ${title}`}
        </h2>
        {onReadChange && (
          <span className="flex h-7 shrink-0 items-center gap-2">
            <Checkbox
              id={field}
              checked={read ?? false}
              aria-label={`Read ${title}`}
              onCheckedChange={onReadChange}
            />
            <Label htmlFor={field}>Read</Label>
          </span>
        )}
      </div>
      {children}
    </section>
  );
}

export function GuideTextView({ text }: { text: string }) {
  return (
    <div className="max-w-2xl min-w-0 text-body leading-relaxed">
      <ResponseMarkdown text={text} />
    </div>
  );
}

export function GuideSectionLoadingView({ writing }: { writing: boolean }) {
  return writing ? (
    <div className="flex max-w-2xl flex-col gap-2">
      <span className="sr-only">Writing this section…</span>
      <Skeleton className="h-4" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-28" />
    </div>
  ) : (
    <p className="text-body text-muted-foreground">Not written yet.</p>
  );
}

export function GuideChangeView({
  ref,
  path,
  lines,
  children,
  onShowFile,
}: {
  ref?: Ref<HTMLElement>;
  path: string;
  lines?: string;
  children: ReactNode;
  onShowFile?(): void;
}) {
  return (
    <section
      ref={ref}
      aria-label={lines ? `${path}, ${lines}` : path}
      className="min-w-0 overflow-hidden rounded-container border"
    >
      <header className="flex min-h-10 min-w-0 items-center gap-2 border-b py-1.5 ps-4 pe-2">
        <span className="flex min-w-0 flex-1 items-baseline gap-2 font-mono text-caption">
          <span className="truncate">{path}</span>
          {lines && <span className="shrink-0 text-muted-foreground">{lines}</span>}
        </span>
        {onShowFile && (
          <Button variant="ghost" size="xs" onClick={onShowFile}>
            Show in All files
          </Button>
        )}
      </header>
      {children}
    </section>
  );
}

export function UnexplainedView({ children }: { children: ReactNode }) {
  return (
    <>
      <p className="text-body text-muted-foreground">
        No section covers these changes. Open them in All files.
      </p>
      <ul className="flex min-w-0 flex-col divide-y overflow-hidden rounded-container border">
        {children}
      </ul>
    </>
  );
}

export function UnexplainedFileView({
  path,
  additions,
  deletions,
  onShow,
}: {
  path: string;
  additions: number;
  deletions: number;
  onShow(): void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full min-w-0 cursor-pointer items-center gap-3 px-4 py-2 text-start hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        onClick={onShow}
      >
        <span className="min-w-0 flex-1 truncate font-mono text-caption">{path}</span>
        <LineCounts additions={additions} deletions={deletions} />
      </button>
    </li>
  );
}

export function GuideQuestionView({
  question,
  answer,
  error,
}: {
  question: string;
  answer: string | null;
  error: string | null;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5 px-4 py-3 text-body">
      <p className="weight-semibold wrap-break-word whitespace-pre-wrap">{question}</p>
      <div role="status" className="max-w-2xl leading-relaxed">
        {answer !== null ? (
          <ResponseMarkdown text={answer} />
        ) : error !== null ? (
          <p className="text-destructive">{error}</p>
        ) : (
          <LoadingText>Reading the code to answer…</LoadingText>
        )}
      </div>
    </li>
  );
}

export function GuideQuestionsView({
  title,
  question,
  questionLimit,
  busy,
  disabled,
  error,
  children,
  onQuestionChange,
  onAsk,
}: {
  title: string;
  question: string;
  questionLimit: number;
  busy: boolean;
  disabled: boolean;
  error?: string;
  children?: ReactNode;
  onQuestionChange(question: string): void;
  onAsk(): void;
}) {
  return (
    <div className="min-w-0 divide-y overflow-hidden rounded-container border">
      {children && (
        <ul aria-label={`Questions about ${title}`} className="min-w-0 divide-y">
          {children}
        </ul>
      )}
      <form
        aria-label={`Ask about ${title}`}
        className="flex min-w-0 flex-col gap-2 p-2"
        onSubmit={(event) => {
          event.preventDefault();
          onAsk();
        }}
      >
        <div className="flex min-w-0 items-end gap-2">
          <Textarea
            aria-label={`Your question about ${title}`}
            placeholder="Ask about this section"
            rows={1}
            maxLength={questionLimit}
            className="min-h-9 flex-1"
            value={question}
            disabled={busy}
            onChange={(event) => onQuestionChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
          />
          <WithTooltip label="Ask">
            <Button
              type="submit"
              variant="ghost"
              size="icon"
              aria-label="Ask"
              disabled={disabled || !question.trim()}
              loading={busy}
            >
              <IconArrowUp aria-hidden="true" />
            </Button>
          </WithTooltip>
        </div>
        {error && (
          <p role="alert" className="px-2 text-body text-destructive">
            {error}
          </p>
        )}
      </form>
    </div>
  );
}
