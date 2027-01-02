import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ButtonGroup } from "@chef/ui/components/button-group";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconClipboard } from "@pixilui/icons/react/clipboard";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconRepository } from "@pixilui/icons/react/repository";
import type { ReactNode } from "react";

import { DetailRow } from "../../../shared/ui/detail-row";

export function MissionWorkspacesView({
  several,
  checkout,
  refreshing,
  disabled,
  error,
  source,
  children,
  onRefresh,
}: {
  several: boolean;
  checkout: boolean;
  refreshing: boolean;
  disabled: boolean;
  error?: string;
  source?: "request" | "service";
  children?: ReactNode;
  onRefresh(): void;
}) {
  return (
    <section aria-label="Mission workspaces" className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-caption text-muted-foreground">
          {several ? "Workspaces" : "Workspace"}
        </h2>
        <WithTooltip label="Refresh">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Refresh"
            aria-busy={refreshing}
            disabled={disabled}
            onClick={onRefresh}
          >
            <IconRegenerate aria-hidden="true" />
          </Button>
        </WithTooltip>
      </div>
      {checkout && (
        <Alert role="note">
          <AlertTitle>Existing checkout</AlertTitle>
          <AlertDescription>
            Changes affect the existing checkout directly, including uncommitted files. Opening this
            Mission does not discard or stage existing changes.
          </AlertDescription>
        </Alert>
      )}
      {error !== undefined && (
        <Alert variant="destructive">
          <AlertTitle>Unable to refresh workspaces</AlertTitle>
          <AlertDescription>
            <p>{error}</p>
            <p>
              {source === "request"
                ? "The last known branch is retained. Check the checkout location, then use Refresh again."
                : "The last known branch is retained. Check the local service, then try Refresh again."}
            </p>
          </AlertDescription>
        </Alert>
      )}
      {children}
    </section>
  );
}

type WorkspaceViewProps = {
  name: string;
  url: string | null;
  branch: string | null;
  target: string | null;
  path: ReactNode;
};

const branchName = (branch: string | null) => branch ?? "Detached HEAD";

function RepositoryName({ name, url }: { name: string; url: string | null }) {
  if (!url) return <span className="truncate">{name}</span>;

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex min-w-0 items-center gap-1.5 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
    >
      <span className="truncate">{name}</span>
      <IconArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    </a>
  );
}

function TargetBranch({ target }: { target: string | null }) {
  if (target === null) return null;

  return (
    <DetailRow Icon={IconPullRequest} label="Target branch">
      <WithTooltip label={target}>
        <span className="truncate font-mono text-caption">{target}</span>
      </WithTooltip>
    </DetailRow>
  );
}

export function SingleWorkspaceView({ name, url, branch, target, path }: WorkspaceViewProps) {
  return (
    <>
      <dl>
        <DetailRow Icon={IconRepository} label="Repository">
          <RepositoryName name={name} url={url} />
        </DetailRow>
        <DetailRow Icon={IconGitBranch} label="Branch">
          <WithTooltip label={branchName(branch)}>
            <span className="truncate font-mono text-caption">{branchName(branch)}</span>
          </WithTooltip>
        </DetailRow>
        <TargetBranch target={target} />
      </dl>
      {path}
    </>
  );
}

export function FoldedWorkspaceView({
  name,
  branch,
  target,
  path,
}: Omit<WorkspaceViewProps, "url">) {
  return (
    <Collapsible>
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-2 rounded-control py-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        }
      >
        <IconRepository aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{name}</span>
          <span className="truncate font-mono text-caption text-muted-foreground">
            {branchName(branch)}
          </span>
        </span>
        <IconForward aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mb-2 ml-6">
        <dl>
          <TargetBranch target={target} />
        </dl>
        {path}
      </CollapsibleContent>
    </Collapsible>
  );
}

const shortPath = (path: string) => {
  const parts = path.split(/[\\/]/).filter(Boolean);

  return parts.length > 1 ? `…/${parts.at(-1)}` : path;
};

export function WorkspacePathView({
  path,
  folder,
  onShow,
  onCopy,
}: {
  path: string;
  folder?: string;
  onShow(): void;
  onCopy(): void;
}) {
  return (
    <ButtonGroup className="mt-1 w-full">
      <WithTooltip label={path}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-w-0 flex-1 justify-start"
          aria-label={`${folder ?? "Copy path"}: ${path}`}
          data-sound={folder === undefined ? "off" : undefined}
          onClick={folder === undefined ? onCopy : onShow}
        >
          <IconKnowledge aria-hidden="true" />
          <span className="truncate font-mono text-caption">{shortPath(path)}</span>
        </Button>
      </WithTooltip>
      {folder !== undefined && (
        <DropdownMenu>
          <WithTooltip label="Path actions">
            <DropdownMenuTrigger
              render={
                <Button type="button" variant="outline" size="icon-sm" aria-label="Path actions" />
              }
            >
              <IconDisclosure aria-hidden="true" />
            </DropdownMenuTrigger>
          </WithTooltip>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onShow}>
              <IconKnowledge aria-hidden="true" />
              {folder}
            </DropdownMenuItem>
            <DropdownMenuItem data-sound="off" onClick={onCopy}>
              <IconClipboard aria-hidden="true" />
              Copy path
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </ButtonGroup>
  );
}
