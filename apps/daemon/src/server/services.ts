import type { Database } from "@chef/database";
import type { Push, Snapshot } from "@chef/protocol";

import type { AgentAccountLogins } from "../agents/account-logins";
import type { AgentAccountManager } from "../agents/accounts";
import type { Bots } from "../agents/bots";
import type { CredentialVault } from "../agents/credentials";
import type { PiExtensions } from "../engines/pi/extensions";
import type { CommitMessageWriter } from "../generation/commit-message";
import type { CookAssistant } from "../generation/cook-assistant";
import type { DraftAssistant } from "../generation/draft-assistant";
import type { PullRequestWriter } from "../generation/pull-request-text";
import type { PromptRephraser } from "../generation/rephrase";
import type { PromptSuggester } from "../generation/suggest-prompt";
import type { ConnectorCatalog } from "../marketplace/connectors";
import type { Marketplace } from "../marketplace/marketplace";
import type { McpServers } from "../mcp/servers";
import type { MissionDeletion } from "../missions/deletion";
import type { PullRequestWatcher } from "../missions/pull-request-watcher";
import type { MissionRefresher } from "../missions/refresh";
import type { DaemonParts } from "../plugins/daemon-parts";
import type { Plugins } from "../plugins/plugins";
import type { KeepAwake } from "../power/keep-awake";
import type { AiReviews } from "../reviews/ai-reviews";
import type { ReadingGuides } from "../reviews/reading-guides";
import type { Speech } from "../speech/speech";
import type { TerminalManager } from "../terminals/terminal-manager";
import type { ThreadManager } from "../threads/thread-manager";
import type { RemoteEndpoint } from "./remote-endpoint";

export interface Services {
  readonly dataDir: string;
  readonly projectsDir: string;
  readonly store: Database;
  readonly shutdown: AbortSignal;
  readonly accounts: AgentAccountManager;
  readonly logins: AgentAccountLogins;
  readonly bots: Bots;
  readonly threads: ThreadManager;
  readonly terminals: TerminalManager;
  readonly mcpServers: McpServers;
  readonly credentials: CredentialVault;
  readonly piExtensions: PiExtensions;
  readonly plugins: Plugins;
  readonly daemonParts: DaemonParts;
  readonly marketplace: Marketplace;
  readonly connectors: ConnectorCatalog;
  // SAFETY: MCP servers, Pi extensions or skills changed; each thread's next run opens a session that loads them anew.
  readonly refreshSessions: () => void;
  readonly rephraser: PromptRephraser;
  readonly promptSuggester: PromptSuggester;
  readonly draftAssistant: DraftAssistant;
  readonly commitMessages: CommitMessageWriter;
  readonly pullRequestTexts: PullRequestWriter;
  readonly cookAssistant: CookAssistant;
  readonly speech: Speech;
  readonly aiReviews: AiReviews;
  readonly readingGuides: ReadingGuides;
  readonly remote: RemoteEndpoint;
  readonly deletion: MissionDeletion;
  readonly refreshMission: MissionRefresher;
  readonly pullRequestWatcher: Pick<PullRequestWatcher, "poke">;
  readonly keepAwake: Pick<KeepAwake, "refresh">;
  readonly broadcast: (push: Push) => void;
  // SAFETY: publishes a snapshot read after this call, shared with every change made meanwhile; use it when a reply doesn't carry its own snapshot.
  readonly snapshotChanged: () => Promise<void>;
  readonly readSnapshot: () => Promise<Snapshot>;
}
