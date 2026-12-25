import { repositoryWebUrl } from "@chef/client-runtime/repository-web-url";
import type { Mission, MissionWorkspace, Project, Repository } from "@chef/domain";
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
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconClipboard } from "@pixilui/icons/react/clipboard";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconKnowledge } from "@pixilui/icons/react/knowledge";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconRepository } from "@pixilui/icons/react/repository";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { desktop, RequestError, useDesktopState, userMessage } from "../../../shared/api";
import { DetailRow } from "../../../shared/ui/detail-row";
import { useMissionPullRequests } from "../model/use-mission-pull-requests";
import { refreshMissionWorkspaces } from "../model/workspace-refresh";

export function MissionWorkspaces({
  mission,
  project,
}: {
  mission: Mission;
  project: Project | null;
}) {
  const { connectionLost } = useDesktopState();
  const { pullRequests } = useMissionPullRequests(mission);
  const repositories = project?.repositories ?? [];
  const [refresh, setRefresh] = useState(0);
  const forceRefresh = useRef(false);
  const [inspection, setInspection] = useState<{
    pending: boolean;
    error?: string;
    source?: "request" | "service";
  }>({ pending: true });

  useEffect(() => {
    if (connectionLost)
      setInspection((current) => (current.source === "service" ? { pending: false } : current));
  }, [connectionLost, inspection.source]);

  useEffect(() => {
    let current = true;
    const refreshing = refreshMissionWorkspaces(mission.id, forceRefresh.current);
    forceRefresh.current = false;

    if (!refreshing) {
      setInspection((state) => (state.pending ? { pending: false } : state));

      return;
    }

    setInspection({ pending: true });
    void refreshing.then(
      () => {
        if (current) setInspection({ pending: false });
      },
      (failure) => {
        if (current)
          setInspection({
            pending: false,
            error: userMessage(failure),
            source: failure instanceof RequestError ? "request" : "service",
          });
      },
    );

    return () => {
      current = false;
    };
  }, [mission.id, refresh]);

  const showError =
    Boolean(inspection.error) && (inspection.source === "request" || !connectionLost);

  return (
    <section aria-label="Mission workspaces" className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs text-muted-foreground">
          {mission.workspaces.length === 1 ? "Workspace" : "Workspaces"}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Refresh"
          title="Refresh"
          aria-busy={inspection.pending}
          disabled={inspection.pending || connectionLost}
          onClick={() => {
            forceRefresh.current = true;
            setRefresh((value) => value + 1);
          }}
        >
          <IconRegenerate aria-hidden="true" />
        </Button>
      </div>
      {mission.mode === "checkout" && (
        <Alert role="note">
          <AlertTitle>Existing checkout</AlertTitle>
          <AlertDescription>
            Changes affect the existing checkout directly, including uncommitted files. Opening this
            Mission does not discard or stage existing changes.
          </AlertDescription>
        </Alert>
      )}
      {showError && (
        <Alert variant="destructive">
          <AlertTitle>Unable to refresh workspaces</AlertTitle>
          <AlertDescription>
            <p>{inspection.error}</p>
            <p>
              {inspection.source === "request"
                ? "The last known branch is retained. Check the checkout location, then use Refresh again."
                : "The last known branch is retained. Check the local service, then try Refresh again."}
            </p>
          </AlertDescription>
        </Alert>
      )}
      {mission.workspaces.map((workspace) => {
        const repository = repositories.find((item) => item.id === workspace.repositoryId);
        const found = pullRequests?.find(
          (entry) => entry.repositoryId === workspace.repositoryId,
        )?.result;

        const target =
          found?.status === "found"
            ? found.pullRequest.baseBranch
            : (repository?.baseBranch ?? null);

        return mission.workspaces.length === 1 ? (
          <SingleWorkspace
            key={workspace.repositoryId}
            workspace={workspace}
            repository={repository}
            target={target}
          />
        ) : (
          <FoldedWorkspace
            key={workspace.repositoryId}
            workspace={workspace}
            repository={repository}
            target={target}
          />
        );
      })}
    </section>
  );
}

type WorkspaceProps = {
  workspace: MissionWorkspace;
  repository: Repository | undefined;
  target: string | null;
};

const branchName = (workspace: MissionWorkspace) => workspace.branch ?? "Detached HEAD";

function RepositoryName({ repository }: { repository: Repository | undefined }) {
  const name = repository?.name ?? "Repository";
  const url = repository ? repositoryWebUrl(repository.remoteUrl) : null;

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
      <span className="truncate font-mono text-xs" title={target}>
        {target}
      </span>
    </DetailRow>
  );
}

function SingleWorkspace({ workspace, repository, target }: WorkspaceProps) {
  return (
    <>
      <dl>
        <DetailRow Icon={IconRepository} label="Repository">
          <RepositoryName repository={repository} />
        </DetailRow>
        <DetailRow Icon={IconGitBranch} label="Branch">
          <span className="truncate font-mono text-xs" title={branchName(workspace)}>
            {branchName(workspace)}
          </span>
        </DetailRow>
        <TargetBranch target={target} />
      </dl>
      <WorkspacePath path={workspace.workspacePath} />
    </>
  );
}

function FoldedWorkspace({ workspace, repository, target }: WorkspaceProps) {
  const name = repository?.name ?? "Repository";

  return (
    <Collapsible>
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-2 rounded-md py-1.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        }
      >
        <IconRepository aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{name}</span>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {branchName(workspace)}
          </span>
        </span>
        <IconForward aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mb-2 ml-6">
        <dl>
          <TargetBranch target={target} />
        </dl>
        <WorkspacePath path={workspace.workspacePath} />
      </CollapsibleContent>
    </Collapsible>
  );
}

const shortPath = (path: string) => {
  const parts = path.split(/[\\/]/).filter(Boolean);

  return parts.length > 1 ? `…/${parts.at(-1)}` : path;
};

function WorkspacePath({ path }: { path: string }) {
  const { server } = useDesktopState();
  const folder = desktop.folderLabel();
  const copy = () =>
    void navigator.clipboard.writeText(path).then(
      () => toast.success("Path copied."),
      () => toast.error("Couldn't copy the path."),
    );

  const show = () =>
    void desktop.showInFolder(path).catch((cause: unknown) => toast.error(userMessage(cause)));

  const open = server === null ? show : copy;

  return (
    <ButtonGroup className="mt-1 w-full">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-w-0 flex-1 justify-start"
        aria-label={`${server === null ? folder : "Copy path"}: ${path}`}
        title={path}
        onClick={open}
      >
        <IconKnowledge aria-hidden="true" />
        <span className="truncate font-mono text-xs">{shortPath(path)}</span>
      </Button>
      {server === null && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="outline" size="icon-sm" aria-label="Path actions" />
            }
          >
            <IconDisclosure aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={show}>
              <IconKnowledge aria-hidden="true" />
              {folder}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={copy}>
              <IconClipboard aria-hidden="true" />
              Copy path
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </ButtonGroup>
  );
}
