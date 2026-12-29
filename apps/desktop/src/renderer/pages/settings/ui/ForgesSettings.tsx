import type { ForgeHost, ForgeProvider, LocalTool } from "@chef/domain";
import type { SnapshotCommand } from "@chef/protocol";
import { useEffect } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useEnvironmentStore, type ForgeStatusLoad } from "../../../shared/model";
import { forgePages, type ForgePage } from "../config/sections";
import { releaseNumber, ToolStatusBadge } from "../lib/tools";
import {
  CliVersionBadge,
  ForgeHostList,
  ForgeHostRow,
  ForgeHostsNotice,
  ForgeHostsView,
  ForgeNotFound,
  ForgeRow,
  ForgeSettingsView,
  GitTool,
  RefreshSourceControl,
  SourceControlSettingsView,
  ToolsNotice,
  UnavailableCli,
} from "./ForgesSettingsView";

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
    <RefreshSourceControl
      checking={checking}
      onRefresh={() => {
        refreshForges();
        refreshTools();
      }}
    />
  );

  const toolsNotice = (
    <ToolsNotice loading={tools === undefined && toolsError === undefined} error={toolsError} />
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

  return (
    <CliVersionBadge
      cli={cli}
      release={releaseNumber(tool.version ?? null)}
      version={tool.version ?? undefined}
    />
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
    <SourceControlSettingsView
      signedIn={signedIn}
      actions={refresh}
      notice={toolsNotice}
      git={git && <GitTool status={git.status} version={git.version ?? undefined} />}
    >
      {forgePages.map((page) => {
        const tool = tools?.find((entry) => entry.id === page.cli);

        return (
          <ForgeRow
            key={page.forge}
            forge={page.forge}
            label={page.label}
            summary={forgeSummary(
              page,
              statuses[page.forge],
              tool,
              view.snapshot.disabledForgeHosts,
            )}
            badge={<CliBadge cli={page.cli} tool={tool} />}
          />
        );
      })}
    </SourceControlSettingsView>
  );
}

export function ForgeSettings({ forge }: { forge: ForgeProvider | undefined }) {
  const { view } = useDesktopState();
  const { statuses, tools, refresh, toolsNotice } = useSourceControl();
  const page = forgePages.find((item) => item.forge === forge);

  if (view.status !== "ready") return null;

  if (!page) return <ForgeNotFound />;

  const tool = tools?.find((entry) => entry.id === page.cli);

  async function save(command: SnapshotCommand) {
    try {
      await desktop.request(command);
    } catch (failure) {
      toast.error(userMessage(failure));
    }
  }

  return (
    <ForgeSettingsView
      forge={page.forge}
      label={page.label}
      cli={page.cli}
      actions={refresh}
      notice={toolsNotice}
    >
      <ForgeHosts
        page={page}
        status={statuses[page.forge]}
        tool={tool}
        disabled={view.snapshot.disabledForgeHosts}
        onEnabledChange={(host, enabled) =>
          void save({ type: "set-forge-host-enabled", host, enabled })
        }
      />
    </ForgeSettingsView>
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
  const signIn = signInCommand(page);

  return (
    <ForgeHostsView badge={tool && <CliBadge cli={cli} tool={tool} />}>
      {tool !== undefined && tool.status !== "installed" && (
        <UnavailableCli status={tool.status} title={title} cli={cli} signInCommand={signIn} />
      )}
      {status === undefined && (
        <ForgeHostsNotice state="checking" title={title} cli={cli} signInCommand={signIn} />
      )}
      {status?.cli === "missing" && tool === undefined && (
        <ForgeHostsNotice state="missing" title={title} cli={cli} signInCommand={signIn} />
      )}
      {(status?.cli === "unavailable" || status?.cli === "failed") && (
        <ForgeHostsNotice
          state="failed"
          title={title}
          cli={cli}
          signInCommand={signIn}
          problem={status.cli === "failed" ? status.message : undefined}
        />
      )}
      {status?.cli === "installed" && status.signIns.length === 0 && (
        <ForgeHostsNotice state="signed-out" title={title} cli={cli} signInCommand={signIn} />
      )}
      {status?.cli === "installed" && status.signIns.length > 0 && (
        <ForgeHostList title={title}>
          {status.signIns.map(({ hostname, login }) => (
            <ForgeHostRow
              key={hostname}
              forge={provider}
              hostname={hostname}
              login={login}
              signInCommand={
                provider === "gitea"
                  ? signIn
                  : provider === "forgejo"
                    ? `fj --host ${hostname} auth login`
                    : `${cli} auth login --hostname ${hostname}`
              }
              enabled={
                !disabled.some((host) => host.provider === provider && host.hostname === hostname)
              }
              onEnabledChange={(enabled) => onEnabledChange({ provider, hostname }, enabled)}
            />
          ))}
        </ForgeHostList>
      )}
    </ForgeHostsView>
  );
}
