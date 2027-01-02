import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { LoadingText } from "@chef/ui/components/spinner";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconUndo } from "@pixilui/icons/react/undo";
import { Link } from "@tanstack/react-router";
import { useId, useRef, type ComponentProps, type ReactNode, type Ref } from "react";

import { MarkdownEditor } from "../../../shared/ui/markdown-editor";
import { ForgeLogo, LineCounts } from "./item-parts";

export function NoRepositoryView() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconPullRequest />
        </EmptyMedia>
        <EmptyTitle>
          <h1>No GitHub or GitLab repository yet</h1>
        </EmptyTitle>
        <EmptyDescription>
          Add a project with one to open a pull request from here.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/settings/projects" />}>
          Open projects
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function ChooseBranchesView({ same }: { same: boolean }) {
  return (
    <p className="text-body text-muted-foreground">
      {same ? "Choose two different branches." : "Choose the branch to merge."}
    </p>
  );
}

export function ComparingView() {
  return (
    <p role="status" className="text-body">
      <LoadingText>Comparing the branches…</LoadingText>
    </p>
  );
}

export function ProblemWithRetryView({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-body">
      <p role="alert" className="text-destructive">
        {message}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function FromMissionView({
  missionId,
  name,
  agentIcon,
}: {
  missionId: string;
  name: string;
  agentIcon?: ReactNode;
}) {
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
      {agentIcon}
      <span className="shrink-0">From the mission</span>
      <Link
        to="/missions/$missionId"
        params={{ missionId }}
        className="min-w-0 truncate weight-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {name}
      </Link>
    </p>
  );
}

export function ComparisonView({
  base,
  head,
  commits,
  files,
  additions,
  deletions,
  unpublished = false,
  mission,
}: {
  base: string | null;
  head: string | null;
  commits: number;
  files: number;
  additions: number;
  deletions: number;
  unpublished?: boolean;
  mission?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-body">
      <p role="status" className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        {commits === 0 ? (
          `Nothing to compare. ${base} already has everything from ${head}.`
        ) : (
          <>
            <span className="text-foreground">
              {`${plural(commits, "commit")}, ${plural(files, "file")}`}
            </span>
            <LineCounts additions={additions} deletions={deletions} />
            {unpublished && <span>Creating it publishes this branch.</span>}
          </>
        )}
      </p>
      {mission}
    </div>
  );
}

export function BranchesView({
  wide,
  repository,
  from,
  into,
}: {
  wide: boolean;
  repository: ReactNode;
  from: ReactNode;
  into: ReactNode;
}) {
  return (
    <div className={`flex min-w-0 gap-3 ${wide ? "items-end" : "flex-col"}`}>
      {repository}
      {from}
      {wide && (
        <IconArrowRight
          aria-hidden="true"
          className="mb-2.5 size-4 shrink-0 text-muted-foreground"
        />
      )}
      {into}
    </div>
  );
}

export function NewPullRequestDetailsView({
  wide,
  children,
}: {
  wide: boolean;
  children: ReactNode;
}) {
  return (
    <aside aria-label="Details" className={`flex min-w-0 flex-col ${wide ? "w-76 shrink-0" : ""}`}>
      {children}
    </aside>
  );
}

export function NewPullRequestFormView({
  request,
  branches,
  comparison,
  title,
  description,
  fromTemplate,
  writing,
  writable,
  undoable,
  writingError,
  creating,
  creatable,
  error,
  pageTab,
  onTitleChange,
  onDescriptionChange,
  onWrite,
  onWritingCancel,
  onUndo,
  onCreate,
}: {
  request: string;
  branches: ReactNode;
  comparison: ReactNode;
  title: string;
  description: string;
  fromTemplate: boolean;
  writing: boolean;
  writable: boolean;
  undoable: boolean;
  writingError?: string;
  creating?: "draft" | "ready";
  creatable: boolean;
  error?: string;
  pageTab: string | null;
  onTitleChange(title: string): void;
  onDescriptionChange(description: string): void;
  onWrite(): void;
  onWritingCancel(): void;
  onUndo(): void;
  onCreate(draft: boolean): void;
}) {
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const busy = creating !== undefined;

  return (
    <form
      aria-label={`New ${request}`}
      className="flex min-w-0 flex-1 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate(false);
      }}
    >
      {branches}
      {comparison}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>Title</Label>
        <Input
          id={`${id}-title`}
          value={title}
          disabled={busy || writing}
          onChange={(event) => onTitleChange(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${id}-description`}>Description</Label>
          <span className="flex items-center gap-1">
            {undoable && !writing && (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onUndo}>
                <IconUndo aria-hidden="true" data-icon="inline-start" />
                Undo
              </Button>
            )}
            {writing ? (
              <>
                <span role="status" className="text-body">
                  <LoadingText>Reading the changes…</LoadingText>
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={onWritingCancel}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!writable || busy}
                onClick={onWrite}
              >
                <IconAi aria-hidden="true" data-icon="inline-start" />
                Write from the changes
              </Button>
            )}
          </span>
        </div>
        <MarkdownEditor
          id={`${id}-description`}
          fieldRef={field}
          value={description}
          disabled={busy || writing}
          invalid={false}
          describedBy={undefined}
          onChange={onDescriptionChange}
        />
        {writingError && (
          <p role="alert" className="text-body text-destructive">
            {`Couldn’t write the description. ${writingError}`}
          </p>
        )}
        {fromTemplate && (
          <p className="text-caption text-muted-foreground">
            {`Filled from the repository’s ${request} template.`}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          disabled={busy}
          render={
            <Link
              to="/contributions"
              search={{ kind: "pull-request" }}
              state={() => (pageTab ? { replacesTab: pageTab } : {})}
            />
          }
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!creatable}
          loading={creating === "draft"}
          onClick={() => onCreate(true)}
        >
          Create as draft
        </Button>
        <Button type="submit" disabled={!creatable} loading={creating === "ready"}>
          {`Create ${request}`}
        </Button>
      </div>
    </form>
  );
}

export function NewPullRequestPageView({
  bodyRef,
  headingRef,
  wide,
  provider,
  repository,
  request,
  children,
}: Pick<ComponentProps<typeof ForgeLogo>, "provider"> & {
  bodyRef?: Ref<HTMLDivElement>;
  headingRef?: Ref<HTMLHeadingElement>;
  wide: boolean;
  repository: string;
  request: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-2">
        <WithTooltip label="Back to contributions">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to contributions"
            render={<Link to="/contributions" search={{ kind: "pull-request" }} />}
          >
            <IconArrowLeft aria-hidden="true" />
          </Button>
        </WithTooltip>
        <ForgeLogo provider={provider} />
        <span className="truncate text-body weight-semibold">{repository}</span>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div ref={bodyRef} className="relative flex min-w-0 flex-col gap-6 px-6 pt-6 pb-16">
          <h1 ref={headingRef} tabIndex={-1} className="text-display weight-bold outline-none">
            {`New ${request}`}
          </h1>
          <div className={`flex min-w-0 ${wide ? "items-start gap-8" : "flex-col gap-6"}`}>
            {children}
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
