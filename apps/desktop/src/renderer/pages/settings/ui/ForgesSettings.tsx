import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconChevronLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronLeft";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import type { ForgeHost, ForgeProvider, LocalTool } from "@chef/domain";
import type { SnapshotCommand } from "@chef/protocol";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { Link } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { plural } from "../../../shared/lib/plural";
import { useEnvironmentStore, type ForgeStatusLoad } from "../../../shared/model";
import { forgePages, type ForgePage } from "../config/sections";
import { releaseNumber, ToolStatusBadge, ToolStatusIcon } from "../lib/tools";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsSection,
  settingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

const code = (text: string) => <code className="rounded bg-muted px-1 font-mono">{text}</code>;

function useSourceControl() {
  const statuses = useEnvironmentStore((state) => state.forgeStatuses);
  const tools = useEnvironmentStore((state) => state.tools);
  const toolsError = useEnvironmentStore((state) => state.toolsError);
  const toolsLoading = useEnvironmentStore((state) => state.toolsLoading);
  const loadForges = useEnvironmentStore((state) => state.loadForges);
  const loadTools = useEnvironmentStore((state) => state.loadTools);
  const refreshForges = useEnvironmentStore((state) => state.refreshForges);
  const refreshTools = useEnvironmentStore((state) => state.refreshTools);

  useEffect(() => {
    loadForges();
    loadTools();
  }, [loadForges, loadTools]);

  const checking = forgePages.some(({ forge }) => statuses[forge] === undefined) || toolsLoading;

  const refresh = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={checking}
      onClick={() => {
        refreshForges();
        refreshTools();
      }}
    >
      <IconArrowRotateClockwise aria-hidden="true" />
      Refresh source control
    </Button>
  );

  const toolsNotice = (
    <>
      {tools === undefined && toolsError === undefined && (
        <p role="status" className="text-sm">
          <ThinkingShimmer>Looking for installed tools…</ThinkingShimmer>
        </p>
      )}
      {toolsError && (
        <p role="alert" className="text-sm text-destructive">
          {toolsError}
        </p>
      )}
    </>
  );

  return { statuses, tools, refresh, toolsNotice };
}

const signInCommand = ({ forge, cli }: ForgePage) =>
  forge === "gitea" ? "tea login add" : `${cli} auth login`;

function forgeSummary(
  page: ForgePage,
  status: ForgeStatusLoad | undefined,
  tool: LocalTool | undefined,
  disabled: ReadonlyArray<ForgeHost>,
): string {
  if (tool && tool.status !== "installed")
    return tool.status === "missing"
      ? `${page.cli} isn’t installed`
      : `${page.cli} didn’t answer its version command`;

  if (status === undefined) return `Checking ${page.cli}…`;
  if (status.cli === "missing") return `${page.cli} isn’t installed`;
  if (status.cli !== "installed") return `Couldn’t read your ${page.cli} sign-ins`;
  if (status.signIns.length === 0) return `Not signed in · run ${signInCommand(page)}`;

  const hidden = status.signIns.filter(({ hostname }) =>
    disabled.some((host) => host.provider === page.forge && host.hostname === hostname),
  ).length;

  const hosts = status.signIns
    .map(({ hostname, login }) => (login ? `${hostname} as ${login}` : hostname))
    .join(", ");

  return `Signed in to ${hosts}${hidden > 0 ? ` · ${hidden} hidden from the picker` : ""}`;
}

function CliBadge({ cli, tool }: { cli: string; tool: LocalTool | undefined }) {
  if (!tool) return null;
  if (tool.status !== "installed") return <ToolStatusBadge status={tool.status} />;
  const version = releaseNumber(tool.version ?? null);

  return (
    <Badge variant="secondary" title={tool.version ?? undefined}>
      {cli} {version ? `v${version}` : "Installed"}
    </Badge>
  );
}

export function SourceControlSettings() {
  const { view } = useDesktopState();
  const { statuses, tools, refresh, toolsNotice } = useSourceControl();

  if (view.status !== "ready") return null;
  const git = tools?.find((entry) => entry.id === "git");
  const signedIn = forgePages.reduce((count, { forge }) => {
    const status = statuses[forge];

    return count + (status?.cli === "installed" ? status.signIns.length : 0);
  }, 0);

  return (
    <SettingsPage
      eyebrow="Workspace"
      title="Source control"
      description="Chef uses your local Git and reuses the sign-ins of gh, glab, tea and fj. It never stores a token."
      actions={refresh}
    >
      {toolsNotice}
      {git && (
        <SettingsSection title="Git" description="Local repositories and cloning from a Git URL.">
          <div className={settingsCard}>
            <article aria-label="git" className="flex items-start gap-3 px-4 py-3">
              <ToolStatusIcon status={git.status} className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <h3 className="font-mono text-sm font-medium">git</h3>
                {git.version && (
                  <p className="mt-0.5 font-mono text-xs break-all text-muted-foreground">
                    {git.version}
                  </p>
                )}
                {git.status === "missing" && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Install Git, then refresh. It must be on the local service’s PATH.
                  </p>
                )}
                {git.status === "error" && (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Git was found but did not answer its version command correctly.
                  </p>
                )}
              </div>
              <ToolStatusBadge status={git.status} />
            </article>
          </div>
        </SettingsSection>
      )}
      <SettingsSection
        title="Hosting services"
        description={`Pull requests, issues and the Clone / Open repository picker. ${plural(signedIn, "account")} signed in.`}
      >
        <ul aria-label="Hosting services" className={settingsCard}>
          {forgePages.map((page) => {
            const tool = tools?.find((entry) => entry.id === page.cli);

            return (
              <li key={page.forge}>
                <Link
                  to="/settings/source-control/$forge"
                  params={{ forge: page.forge }}
                  className={settingsLinkRow}
                >
                  <SettingsRow
                    icon={<RepositoryIcon repository={{ provider: page.forge, avatarUrl: null }} />}
                    title={page.label}
                    description={forgeSummary(
                      page,
                      statuses[page.forge],
                      tool,
                      view.snapshot.disabledForgeHosts,
                    )}
                  >
                    <CliBadge cli={page.cli} tool={tool} />
                    <SettingsRowChevron />
                  </SettingsRow>
                </Link>
              </li>
            );
          })}
        </ul>
      </SettingsSection>
    </SettingsPage>
  );
}

export function ForgeSettings({ forge }: { forge: ForgeProvider | undefined }) {
  const { view } = useDesktopState();
  const { statuses, tools, refresh, toolsNotice } = useSourceControl();
  const page = forgePages.find((item) => item.forge === forge);

  if (view.status !== "ready") return null;

  const back = (
    <Button
      variant="ghost"
      size="sm"
      render={<Link to="/settings/source-control" aria-label="Back to source control" />}
      className="text-muted-foreground"
    >
      <IconChevronLeft aria-hidden="true" />
      Source control
    </Button>
  );

  if (!page)
    return (
      <SettingsPage back={back} title="Service not found">
        <p role="alert" className="text-sm text-muted-foreground">
          Chef doesn’t support this hosting service. Pick one from Source control.
        </p>
      </SettingsPage>
    );

  const tool = tools?.find((entry) => entry.id === page.cli);

  async function save(command: SnapshotCommand) {
    try {
      await desktop.request(command);
    } catch (failure) {
      toast.error(userMessage(failure));
    }
  }

  return (
    <SettingsPage
      back={back}
      eyebrow="Source control"
      title={page.label}
      description={
        <>
          Chef reuses the hosts you signed in to with {code(page.cli)}. Sign in or out with the CLI,
          then refresh.
        </>
      }
      icon={
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 [&_img]:size-6 [&_svg]:size-5"
        >
          <RepositoryIcon repository={{ provider: page.forge, avatarUrl: null }} />
        </span>
      }
      actions={refresh}
    >
      {toolsNotice}
      <ForgeHosts
        page={page}
        status={statuses[page.forge]}
        tool={tool}
        disabled={view.snapshot.disabledForgeHosts}
        onEnabledChange={(host, enabled) =>
          void save({ type: "set-forge-host-enabled", host, enabled })
        }
      />
    </SettingsPage>
  );
}

function ForgeHosts({
  page,
  status,
  tool,
  disabled,
  onEnabledChange,
}: {
  page: ForgePage;
  status: ForgeStatusLoad | undefined;
  tool: LocalTool | undefined;
  disabled: ReadonlyArray<ForgeHost>;
  onEnabledChange(host: ForgeHost, enabled: boolean): void;
}) {
  const { forge: provider, label: title, cli } = page;
  const notice = (icon: ReactNode, heading: string, description: ReactNode) => (
    <SettingsRow icon={icon} title={heading} description={description} />
  );

  const signIn = code(signInCommand(page));

  return (
    <SettingsSection
      title="Hosts"
      description="Each switch only controls the Clone / Open repository picker — not change requests already in your projects."
      action={
        tool && (
          <div className="shrink-0 self-start">
            <CliBadge cli={cli} tool={tool} />
          </div>
        )
      }
    >
      <div className={settingsCard}>
        {tool !== undefined && tool.status !== "installed" && (
          <SettingsRow
            icon={<ToolStatusIcon status={tool.status} />}
            title={<span className="font-mono">{cli}</span>}
            description={
              tool.status === "missing" ? (
                <>
                  {cli} isn’t installed. Install the {title} CLI, sign in with {signIn}, then
                  refresh.
                </>
              ) : (
                `${cli} was found but didn’t answer its version command.`
              )
            }
          />
        )}

        {status === undefined && (
          <div role="status">
            {notice(<Spinner />, `Checking ${cli}…`, "Reading the hosts you signed in to.")}
          </div>
        )}

        {status?.cli === "missing" &&
          tool === undefined &&
          notice(
            <IconCircleDotted />,
            `${cli} isn’t installed`,
            <>
              Install the {title} CLI, sign in with {signIn}, then refresh.
            </>,
          )}

        {(status?.cli === "unavailable" || status?.cli === "failed") &&
          notice(
            <IconExclamationTriangle />,
            `Couldn’t read your ${cli} sign-ins`,
            status.cli === "failed"
              ? status.message
              : `Check your CLI configuration or update ${cli}, then refresh.`,
          )}

        {status?.cli === "installed" &&
          status.signIns.length === 0 &&
          notice(
            <IconCircleDotted />,
            "Not signed in",
            <>Sign in with {signIn} in a terminal, then refresh.</>,
          )}

        {status?.cli === "installed" && status.signIns.length > 0 && (
          <ul aria-label={`${title} hosts`} className="divide-y">
            {status.signIns.map(({ hostname, login }) => {
              const enabled = !disabled.some(
                (host) => host.provider === provider && host.hostname === hostname,
              );

              return (
                <li key={hostname}>
                  <SettingsRow
                    icon={<RepositoryIcon repository={{ provider, avatarUrl: null }} />}
                    title={hostname}
                    description={
                      login ? (
                        `Signed in as ${login}. Off = hide from Clone / Open; sign-in kept.`
                      ) : (
                        <>
                          Couldn’t verify this sign-in. Run{" "}
                          {provider === "gitea"
                            ? signIn
                            : provider === "forgejo"
                              ? code(`fj --host ${hostname} auth login`)
                              : code(`${cli} auth login --hostname ${hostname}`)}
                          .
                        </>
                      )
                    }
                  >
                    <div className="flex flex-col items-end gap-1">
                      <span aria-hidden="true" className="text-xs text-muted-foreground">
                        Show in repository picker
                      </span>
                      <Switch
                        aria-label={`Show ${hostname} in the repository picker`}
                        checked={enabled}
                        onCheckedChange={(checked) =>
                          onEnabledChange({ provider, hostname }, checked)
                        }
                      />
                    </div>
                  </SettingsRow>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SettingsSection>
  );
}
