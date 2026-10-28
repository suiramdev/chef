import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import type { ForgeHost, ForgeProvider, LocalTool } from "@chef/domain";
import type { SnapshotCommand } from "@chef/protocol";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useEffect, type ReactNode } from "react";
import { toast } from "sonner";

import { RepositoryIcon } from "../../../entities/repository";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore, type ForgeStatusLoad } from "../../../shared/model";
import { releaseNumber, ToolStatusBadge, ToolStatusIcon } from "../lib/tools";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

const forges = [
  { provider: "github", title: "GitHub", cli: "gh" },
  { provider: "gitlab", title: "GitLab", cli: "glab" },
  { provider: "gitea", title: "Gitea / Codeberg", cli: "tea" },
  { provider: "forgejo", title: "Forgejo", cli: "fj" },
] as const;

const code = (text: string) => <code className="rounded bg-muted px-1 font-mono">{text}</code>;

export function ForgesSettings() {
  const { view } = useDesktopState();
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

  if (view.status !== "ready") return null;
  const { disabledForgeHosts } = view.snapshot;
  const checking = forges.some(({ provider }) => statuses[provider] === undefined) || toolsLoading;
  const git = tools?.find((entry) => entry.id === "git");

  async function save(command: SnapshotCommand) {
    try {
      await desktop.request(command);
    } catch (failure) {
      toast.error(userMessage(failure));
    }
  }

  return (
    <SettingsPage
      title="Source Control"
      description="Local Git, plus hosts signed in with gh, glab, tea or fj. Chef reuses their sign-in and never stores a token."
      actions={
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
      }
    >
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
      {git && (
        <SettingsSection title="Git">
          <div className={settingsCard}>
            <article aria-label="git" className="flex items-start gap-3 px-4 py-3">
              <ToolStatusIcon status={git.status} className="mt-0.5 size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <h3 className="font-mono text-sm font-medium">git</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Local repositories and cloning from a Git URL.
                </p>
                {git.version && (
                  <p className="mt-1.5 font-mono text-xs break-all text-muted-foreground">
                    {git.version}
                  </p>
                )}
                {git.status === "missing" && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Install Git, then refresh. It must be on the local service’s PATH.
                  </p>
                )}
                {git.status === "error" && (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Git was found but did not answer its version command correctly.
                  </p>
                )}
              </div>
              <ToolStatusBadge status={git.status} />
            </article>
          </div>
        </SettingsSection>
      )}
      {forges.map((forge) => (
        <ForgeSection
          key={forge.provider}
          {...forge}
          status={statuses[forge.provider]}
          tool={tools?.find((entry) => entry.id === forge.cli)}
          disabled={disabledForgeHosts}
          onEnabledChange={(host, enabled) =>
            void save({ type: "set-forge-host-enabled", host, enabled })
          }
        />
      ))}
    </SettingsPage>
  );
}

function ForgeSection({
  provider,
  title,
  cli,
  status,
  tool,
  disabled,
  onEnabledChange,
}: {
  provider: ForgeProvider;
  title: string;
  cli: string;
  status: ForgeStatusLoad | undefined;
  tool: LocalTool | undefined;
  disabled: ReadonlyArray<ForgeHost>;
  onEnabledChange(host: ForgeHost, enabled: boolean): void;
}) {
  const notice = (icon: ReactNode, heading: string, description: ReactNode) => (
    <SettingsRow icon={icon} title={heading} description={description} />
  );

  const signIn = code(provider === "gitea" ? "tea login add" : `${cli} auth login`);
  const version = releaseNumber(tool?.version ?? null);

  return (
    <SettingsSection
      title={title}
      description={`Hosts signed in with ${cli}. Each switch only controls the Clone / Open repository picker — not change requests already in your projects.`}
      action={
        tool && (
          <div className="shrink-0 self-start">
            {tool.status === "installed" ? (
              <Badge variant="secondary" title={tool.version ?? undefined}>
                {cli} {version ? `v${version}` : "Installed"}
              </Badge>
            ) : (
              <ToolStatusBadge status={tool.status} />
            )}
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
