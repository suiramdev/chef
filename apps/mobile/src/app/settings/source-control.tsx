import type { ForgeProvider } from "@chef/domain";
import { useCallback } from "react";

import { useRemote } from "../../model/remote";
import { ForgeView, SourceControlView } from "../../screens/settings/source-control-view";
import { SwitchRow, useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";

const forges = [
  { provider: "github", label: "GitHub", cli: "gh", command: "gh auth login" },
  { provider: "gitlab", label: "GitLab", cli: "glab", command: "glab auth login" },
  { provider: "gitea", label: "Gitea / Codeberg", cli: "tea", command: "tea login add" },
  { provider: "forgejo", label: "Forgejo", cli: "fj", command: "fj auth login" },
] as const satisfies ReadonlyArray<{
  provider: ForgeProvider;
  label: string;
  cli: string;
  command: string;
}>;

function Forge({
  forge,
  environment,
  snapshot,
  editable,
}: ServerPage & { readonly forge: (typeof forges)[number] }) {
  const { provider, label, cli, command } = forge;
  const remote = useRemote(environment.key, { type: "forge-status", provider }, "forge-status", {
    timeoutMs: 30_000,
  });

  const { save } = useSave(environment.key);
  const status = remote.value?.status;
  const refresh = useCallback(() => void remote.refresh(), [remote]);

  return (
    <ForgeView
      label={label}
      cli={cli}
      command={command}
      server={environment.label}
      state={
        !status
          ? "checking"
          : status.cli !== "installed"
            ? "missing"
            : status.signIns.length === 0
              ? "signed-out"
              : "signed-in"
      }
      problem={remote.error}
      refreshing={remote.loading}
      onRefresh={refresh}
    >
      {status?.signIns.map(({ hostname, login }) => (
        <SwitchRow
          key={hostname}
          title={hostname}
          detail={login ? `Signed in as ${login}` : "Signed in"}
          value={
            !snapshot.disabledForgeHosts.some(
              (host) => host.provider === provider && host.hostname === hostname,
            )
          }
          disabled={!editable}
          onChange={(enabled) =>
            save({ type: "set-forge-host-enabled", host: { provider, hostname }, enabled })
          }
        />
      ))}
    </ForgeView>
  );
}

function SourceControl(page: ServerPage) {
  const tools = useRemote(page.environment.key, { type: "tools" }, "tools");
  const git = tools.value?.tools.find((tool) => tool.id === "git");

  return (
    <SourceControlView
      git={
        git?.status === "missing"
          ? "Not installed"
          : (git?.version ?? (tools.loading ? "Checking…" : null))
      }
    >
      {forges.map((forge) => (
        <Forge key={forge.provider} forge={forge} {...page} />
      ))}
    </SourceControlView>
  );
}

export default function SourceControlScreen() {
  return (
    <ServerPageScreen title="Source control">
      {(page) => <SourceControl {...page} />}
    </ServerPageScreen>
  );
}
