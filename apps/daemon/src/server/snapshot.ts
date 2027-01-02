import { sep } from "node:path";

import type { Database } from "@chef/database";
import type { Snapshot } from "@chef/protocol";

import { snapshotAgentAccount } from "../agents/accounts";
import { resolveDefaultBotId } from "../agents/bots";
import type { CredentialVault } from "../agents/credentials";
import type { DraftAssistant } from "../generation/draft-assistant";
import type { ConnectorCatalog } from "../marketplace/connectors";
import type { HostedMarketplace } from "../marketplace/hosted";
import type { McpServers } from "../mcp/servers";
import type { KeepAwake } from "../power/keep-awake";
import type { TerminalManager } from "../terminals/terminal-manager";
import type { ThreadManager } from "../threads/thread-manager";

export function displayedProjectsDirectory(projectsDir: string): string {
  const home = process.env.HOME ?? process.env.USERPROFILE;

  return home && (projectsDir === home || projectsDir.startsWith(home + sep))
    ? `~${projectsDir.slice(home.length)}`
    : projectsDir;
}

export interface SnapshotSources {
  readonly store: Pick<Database, "snapshot">;
  readonly terminals: Pick<TerminalManager, "projectSession">;
  readonly threads: Pick<
    ThreadManager,
    "activity" | "chatActivity" | "waitingApprovals" | "compactingThreadIds"
  >;
  readonly draftAssistant: Pick<DraftAssistant, "assists">;
  readonly mcpServers: Pick<McpServers, "list">;
  readonly credentials: Pick<CredentialVault, "list">;
  readonly connectors: Pick<ConnectorCatalog, "state">;
  readonly hosted: Pick<HostedMarketplace, "revision">;
  readonly keepAwake: Pick<KeepAwake, "unavailable">;
  readonly projectsDirectory: string;
}

export function snapshotReader({
  store,
  terminals,
  threads,
  draftAssistant,
  mcpServers,
  credentials,
  connectors,
  hosted,
  keepAwake,
  projectsDirectory,
}: SnapshotSources) {
  let snapshotRevision = 0;

  return async function readSnapshot(): Promise<Snapshot> {
    // SAFETY: the revision is taken before reading, and queries share one connection, so a higher revision never holds older state. Starting from the clock keeps it rising across daemon restarts.
    const revision = (snapshotRevision = Math.max(snapshotRevision + 1, Date.now()));
    const activeBeforeRead = threads.activity();
    const snapshot = await store.snapshot();
    const active = threads.activity();
    const activeThreads = new Set(active.map(({ threadId }) => threadId));
    const endedDuringRead = activeBeforeRead.filter(({ threadId }) => !activeThreads.has(threadId));

    return {
      ...snapshot,
      revision,
      agentAccounts: snapshot.agentAccounts.map(snapshotAgentAccount),
      sessions: snapshot.sessions.map((session) =>
        session.kind === "terminal" ? terminals.projectSession(session) : session,
      ),
      activity: [...active, ...endedDuringRead],
      chatActivity: threads.chatActivity(),
      waitingApprovals: threads.waitingApprovals(),
      compactingThreadIds: threads.compactingThreadIds(),
      draftAssists: draftAssistant
        .assists()
        .filter((assist) => snapshot.drafts.some((draft) => draft.id === assist.draftId)),
      projectsDirectory,
      defaultBotId: resolveDefaultBotId(snapshot.defaultBotId, snapshot.bots),
      mcpServers: await mcpServers.list(),
      credentials: await credentials.list(),
      connectorUpdates: connectors.state(),
      marketplaceRevision: hosted.revision(),
      keepAwakeUnavailable: keepAwake.unavailable,
    };
  };
}
