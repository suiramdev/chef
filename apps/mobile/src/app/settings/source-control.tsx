import type { ForgeProvider } from "@chef/domain";
import { useCallback } from "react";

import { useRemote } from "../../model/remote";
import { SwitchRow, useSave } from "../../settings/parts";
import { type ServerPage, ServerPageScreen } from "../../settings/server-page";
import { Button } from "../../ui/controls";
import { Problem } from "../../ui/feedback";
import { Group, Note, Row, SectionHeader } from "../../ui/list";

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
    <>
      <SectionHeader
        title={label}
        action={
          <Button label="Refresh" size="sm" tone="ghost" busy={remote.loading} onPress={refresh} />
        }
      />
      {remote.error ? (
        <Problem message={remote.error} onRetry={refresh} />
      ) : (
        <Group>
          {!status ? (
            <Row title="Checking…" tone="dim" />
          ) : status.cli !== "installed" ? (
            <Row
              icon="terminal"
              title={`${cli} isn’t installed`}
              detail={`Install it on ${environment.label} to use ${label}.`}
            />
          ) : status.signIns.length === 0 ? (
            <Row
              icon="lock"
              title="Not signed in"
              detail={`Run ${command} on ${environment.label}.`}
            />
          ) : (
            status.signIns.map(({ hostname, login }) => (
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
            ))
          )}
        </Group>
      )}
    </>
  );
}

function SourceControl(page: ServerPage) {
  const tools = useRemote(page.environment.key, { type: "tools" }, "tools");
  const git = tools.value?.tools.find((tool) => tool.id === "git");

  return (
    <>
      <SectionHeader title="Git" />
      <Group>
        <Row
          icon="git-branch"
          title="git"
          detail={
            git?.status === "missing"
              ? "Not installed"
              : (git?.version ?? (tools.loading ? "Checking…" : null))
          }
        />
      </Group>
      {forges.map((forge) => (
        <Forge key={forge.provider} forge={forge} {...page} />
      ))}
      <Note>
        Chef reuses the accounts these command-line tools are signed in to on the server. You can
        run the sign-in from a mission’s terminal.
      </Note>
    </>
  );
}

export default function SourceControlScreen() {
  return (
    <ServerPageScreen title="Source control">
      {(page) => <SourceControl {...page} />}
    </ServerPageScreen>
  );
}
