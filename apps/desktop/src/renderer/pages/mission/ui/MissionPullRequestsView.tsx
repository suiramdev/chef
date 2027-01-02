import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@chef/ui/components/item";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconFailed } from "@pixilui/icons/react/failed";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconMergeConflict } from "@pixilui/icons/react/merge-conflict";
import { IconMinusCircle } from "@pixilui/icons/react/minus-circle";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { useId, type ReactNode } from "react";

import {
  PullRequestStateIcon,
  stateLabels,
  type PullRequestState,
} from "./pull-request-parts-view";

export function PullRequestRowView({
  reference,
  title,
  url,
  state,
  repository,
  headBranch,
  baseBranch,
  checks,
  conflicting = false,
  fix,
  fixReason,
  onDetails,
}: {
  reference: string;
  title: string;
  url: string;
  state: PullRequestState;
  repository?: string;
  headBranch: string;
  baseBranch: string;
  checks?: ReactNode;
  conflicting?: boolean;
  fix?: ReactNode;
  fixReason?: ReactNode;
  onDetails(): void;
}) {
  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemMedia variant="icon">
        <PullRequestStateIcon state={state} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span className="truncate">{`${reference} ${title}`}</span>
            <IconArrowUpRight
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </a>
          <Badge variant={state === "closed" ? "outline" : "secondary"}>{stateLabels[state]}</Badge>
        </ItemTitle>
        <ItemDescription>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-caption">
            {repository !== undefined && <span>{repository}</span>}
            <span className="inline-flex min-w-0 items-center gap-1 font-mono">
              <IconGitBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{headBranch}</span>
              <span aria-hidden="true">→</span>
              <span className="sr-only">into</span>
              <span className="truncate">{baseBranch}</span>
            </span>
            {checks}
          </span>
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Details for ${reference}`}
          onClick={onDetails}
        >
          Details
        </Button>
      </ItemActions>
      {conflicting && (
        <ItemFooter>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-2.5">
            <span className="inline-flex items-center gap-1.5 text-body text-destructive">
              <IconMergeConflict aria-hidden="true" className="size-4 shrink-0" />
              {`Conflicts with ${baseBranch}`}
            </span>
            {fixReason && <span className="text-caption text-muted-foreground">{fixReason}</span>}
            {fix && <span className="ml-auto">{fix}</span>}
          </div>
        </ItemFooter>
      )}
    </Item>
  );
}

export function WorkspaceRowView({
  name,
  branch,
  status,
  request,
  creatable = false,
  form,
  children,
  onCreate,
}: {
  name: string;
  branch: string | null;
  status: "none" | "unavailable" | "detached" | "not-github";
  request: string;
  creatable?: boolean;
  form?: ReactNode;
  children: ReactNode;
  onCreate(): void;
}) {
  return (
    <Item role="listitem" variant="outline" size="sm">
      <ItemMedia variant="icon" className="self-start">
        {status === "unavailable" ? (
          <IconFailed aria-hidden="true" className="text-destructive" />
        ) : status === "none" ? (
          <IconPullRequest aria-hidden="true" className="text-muted-foreground" />
        ) : (
          <IconMinusCircle aria-hidden="true" className="text-muted-foreground" />
        )}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <span className="truncate">{name}</span>
          {branch && (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-caption font-normal text-muted-foreground">
              <IconGitBranch aria-hidden="true" className="size-3 shrink-0" />
              <span className="truncate">{branch}</span>
            </span>
          )}
        </ItemTitle>
        {children}
      </ItemContent>
      {creatable && (
        <ItemActions>
          <Button type="button" variant="outline" size="sm" onClick={onCreate}>
            {`Create ${request}`}
          </Button>
        </ItemActions>
      )}
      {form && (
        <ItemFooter>
          <div className="w-full border-t pt-3">{form}</div>
        </ItemFooter>
      )}
    </Item>
  );
}

export function MissionPullRequestsView({
  heading,
  request,
  forge,
  loading,
  announcement,
  error,
  listLabel,
  children,
  onRefresh,
}: {
  heading: string;
  request: string;
  forge: string;
  loading: boolean;
  announcement: string;
  error?: string;
  listLabel: string;
  children?: ReactNode;
  onRefresh(): void;
}) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="min-w-0 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="text-caption weight-semibold text-muted-foreground">
          {heading}
        </h2>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Refresh ${request}`}
                aria-busy={loading}
                disabled={loading}
                onClick={onRefresh}
              />
            }
          >
            <IconRegenerate aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>{`Refresh from ${forge}`}</TooltipContent>
        </Tooltip>
      </div>
      <p role="status" className="sr-only">
        {loading ? `Checking ${forge}…` : ""}
      </p>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error} Refresh to try again.
        </p>
      )}
      {children && <ItemGroup aria-label={listLabel}>{children}</ItemGroup>}
    </section>
  );
}
