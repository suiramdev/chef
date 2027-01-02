import { Button } from "@chef/ui/components/button";
import { ComposerWave } from "@chef/ui/components/composer";
import { Kbd } from "@chef/ui/components/kbd";
import {
  MarkdownDocument,
  type MarkdownDocumentHandle,
} from "@chef/ui/components/markdown-document";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger, WithTooltip } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowUp } from "@pixilui/icons/react/arrow-up";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { Link } from "@tanstack/react-router";
import type { ReactNode, Ref } from "react";

export type Assist = "idle" | "working" | "landed";

const askShortcut = navigator.platform.startsWith("Mac") ? "⌘J" : "Ctrl+J";

export function DraftEditorHeaderView({
  projectName,
  title,
  save,
  working = false,
  launching = false,
  launchable,
  onClose,
  onAsk,
  onLaunch,
  onDelete,
}: {
  projectName: string;
  title: string;
  save: "saved" | "saving" | "error";
  working?: boolean;
  launching?: boolean;
  launchable: boolean;
  onClose(): void;
  onAsk(): void;
  onLaunch(): void;
  onDelete(): void;
}) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border/60 px-3">
      <WithTooltip label="Back to drafts">
        <Button
          variant="ghost"
          size="icon-sm"
          className="lg:hidden"
          aria-label="Back to drafts"
          onClick={onClose}
        >
          <IconArrowLeft aria-hidden="true" />
        </Button>
      </WithTooltip>
      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 flex-1 items-center gap-1 px-1 text-body text-muted-foreground"
      >
        <IconKnowledge aria-hidden="true" className="size-4 shrink-0" />
        <span className="max-w-40 truncate">{projectName}</span>
        <IconForward aria-hidden="true" className="size-3.5 shrink-0" />
        <span aria-current="page" className="truncate text-foreground">
          {title}
        </span>
      </nav>
      <span role="status" className="px-2 text-caption text-muted-foreground tabular-nums">
        {save === "saving" ? "Saving…" : save === "saved" ? "Saved" : ""}
      </span>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-keyshortcuts={askShortcut === "⌘J" ? "Meta+J" : "Control+J"}
              disabled={working}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onAsk}
            >
              <IconAi aria-hidden="true" />
              Ask AI
            </Button>
          }
        />
        <TooltipContent>
          Rewrite the selection or the whole draft <Kbd>{askShortcut}</Kbd>
        </TooltipContent>
      </Tooltip>
      <Button size="sm" disabled={!launchable} loading={launching} onClick={onLaunch}>
        <IconArrowUp aria-hidden="true" />
        Launch
      </Button>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Delete draft ${title}`}
              onClick={onDelete}
            >
              <IconDelete aria-hidden="true" />
            </Button>
          }
        />
        <TooltipContent>Delete draft</TooltipContent>
      </Tooltip>
    </header>
  );
}

export function DraftHistoryView({
  edited,
  launched,
  missionId,
  missionName,
}: {
  edited: string;
  launched?: string;
  missionId?: string;
  missionName?: string;
}) {
  return (
    <p className="mt-3 mb-8 flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-muted-foreground">
      <span>{`Edited ${edited}`}</span>
      {launched !== undefined && (
        <>
          <span aria-hidden="true">·</span>
          <span>{`Launched ${launched}`}</span>
          {missionId !== undefined && (
            <Link
              to="/missions/$missionId"
              params={{ missionId }}
              className="inline-flex items-center gap-0.5 rounded-sm text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {`Open “${missionName}”`}
              <IconArrowUpRight aria-hidden="true" className="size-3.5" />
            </Link>
          )}
        </>
      )}
    </p>
  );
}

export function DraftEditorView({
  headingRef,
  documentRef,
  header,
  heading,
  title,
  titleLimit,
  titlePlaceholder,
  titleAssist = "idle",
  focusTitle = false,
  history,
  error,
  initialBody,
  assist = "idle",
  askBar,
  dialog,
  onAsk,
  onTitleChange,
  onTitleBlur,
  onBodyChange,
  onFocusBody,
}: {
  headingRef?: Ref<HTMLHeadingElement>;
  documentRef?: Ref<MarkdownDocumentHandle>;
  header: ReactNode;
  heading: string;
  title: string;
  titleLimit?: number;
  titlePlaceholder: string;
  titleAssist?: Assist;
  focusTitle?: boolean;
  history: ReactNode;
  error?: string;
  initialBody: string;
  assist?: Assist;
  askBar?: ReactNode;
  dialog?: ReactNode;
  onAsk(): void;
  onTitleChange(title: string): void;
  onTitleBlur(): void;
  onBodyChange(body: string): void;
  onFocusBody(position?: "end"): void;
}) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() !== "j" || !(event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        onAsk();
      }}
    >
      {header}

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex min-h-full flex-col">
          <article className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-12 pt-12 pb-12">
            <h2 ref={headingRef} tabIndex={-1} className="sr-only">
              {heading}
            </h2>
            <div
              data-slot="assist-field"
              data-assist={titleAssist === "idle" ? undefined : titleAssist}
              className="relative -mx-4 -my-2 rounded-container px-4 py-2"
            >
              <input
                data-slot="assist-field-input"
                aria-label="Title"
                aria-busy={titleAssist === "working" || undefined}
                readOnly={assist === "working"}
                value={title}
                maxLength={titleLimit}
                placeholder={titlePlaceholder}
                autoFocus={focusTitle}
                onChange={(event) => onTitleChange(event.target.value)}
                onBlur={onTitleBlur}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  onFocusBody();
                }}
                className="w-full bg-transparent text-display weight-bold text-foreground outline-none placeholder:text-muted-foreground"
              />
              <ComposerWave state={titleAssist} />
            </div>
            {history}

            {error !== undefined && (
              <p role="alert" className="mb-4 text-body text-destructive">
                {error}
              </p>
            )}

            <MarkdownDocument
              ref={documentRef}
              defaultValue={initialBody}
              assist={assist}
              onAsk={onAsk}
              askShortcut={askShortcut}
              onChange={onBodyChange}
              placeholder={`Describe the feature. Type / for blocks, ${askShortcut} to ask AI.`}
              aria-label="Draft"
            />
            <div
              aria-hidden="true"
              className="min-h-24 flex-1 cursor-text"
              onMouseDown={(event) => {
                event.preventDefault();
                onFocusBody("end");
              }}
            />
          </article>

          {askBar && (
            <div className="pointer-events-none sticky bottom-0 z-30 px-6 pb-6">
              <div className="pointer-events-auto mx-auto w-full max-w-2xl">{askBar}</div>
            </div>
          )}
        </div>
      </ScrollArea>

      {dialog}
    </div>
  );
}
