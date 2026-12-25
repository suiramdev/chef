import { join, relative, resolve, isAbsolute } from "node:path";

import {
  threadBackgroundCompaction,
  threadCompactionWindow,
  type ThreadSettings,
} from "@chef/domain";
import type { CredentialStore, Provider } from "@earendil-works/pi-ai";
import type { GoogleAiUltraClient } from "@earendil-works/pi-ai/providers/google-ai-ultra";

import type { SecretStore } from "../../shared/secrets";
import { skillLocation } from "../../skills/catalog";
import type { SkillSources, SkillStates } from "../../skills/discovery";
import { PiAccountRuntime } from "./account-runtime";
import { defaultPiCompaction, type PiCompaction } from "./compaction";
import { ChefCredentialStore } from "./credential-store";
import type { PiMcpHost } from "./mcp";
import { type ProviderAccountDatabase, ProviderAccounts } from "./provider-accounts";
import { openPiDirectory, PiUnavailableError } from "./sdk";
import { defaultStallWatch, type StallWatch } from "./stream-watchdog";

export interface PiRuntimeOptions {
  readonly dataDirectory: string;
  readonly database: ProviderAccountDatabase;
  readonly secrets: SecretStore;
  readonly nativeProviders?: ReadonlyArray<Provider>;
  readonly googleClient?: GoogleAiUltraClient;
  readonly mcp?: PiMcpHost;
  readonly extensions?: PiExtensionsHost;
  readonly stallWatch?: StallWatch;
  readonly skills?: PiSkillsHost;
  readonly threadSettings?: () => Promise<ThreadSettings>;
}

export interface PiSkillsHost {
  readonly home: string | null;
  readonly states: () => Promise<SkillStates>;
}

// SAFETY: structural host (satisfied by the daemon's PiExtensions service) so the runtime never imports the service that imports it. The revision changes whenever an extension is turned on or off, or a package is installed, updated or removed.
export interface PiExtensionsHost {
  readonly revision: number;
  readonly sessionSettings: () => Promise<{
    readonly extensions: ReadonlyArray<string>;
    readonly packages: ReadonlyArray<
      string | { readonly source: string; readonly extensions: string[] }
    >;
  }>;
}

export class PiRuntime {
  readonly paths: {
    readonly root: string;
    readonly agentDir: string;
    readonly sessionDir: string;
    readonly modelsPath: string;
    readonly discoveredModelsPath: string;
  };

  readonly skills: SkillSources;
  readonly skillStates: () => Promise<SkillStates>;

  readonly nativeProviders: ReadonlyArray<Provider>;
  readonly googleClient: GoogleAiUltraClient | undefined;
  readonly mcp: PiMcpHost | undefined;
  readonly extensions: PiExtensionsHost | undefined;
  readonly stallWatch: StallWatch;
  private readonly accounts = new Map<string, PiAccountRuntime>();
  private readonly providerAccountsOf = new Map<string, ProviderAccounts>();

  constructor(private readonly options: PiRuntimeOptions) {
    const { root, agentDir } = openPiDirectory(options.dataDirectory);
    const skills = skillLocation(options.dataDirectory);

    this.paths = {
      root,
      agentDir,
      sessionDir: join(root, "sessions"),
      modelsPath: join(root, "models.json"),
      discoveredModelsPath: join(root, "discovered-models.json"),
    };

    this.skills = { location: skills, home: options.skills?.home ?? null };
    this.skillStates = options.skills?.states ?? (async () => new Map());

    this.nativeProviders = options.nativeProviders ?? [];
    this.googleClient = options.googleClient;
    this.mcp = options.mcp;
    this.extensions = options.extensions;
    this.stallWatch = options.stallWatch ?? defaultStallWatch;
  }

  async compaction(): Promise<PiCompaction> {
    const settings = await this.options.threadSettings?.();

    return settings
      ? {
          window: threadCompactionWindow(settings),
          background: threadBackgroundCompaction(settings),
        }
      : defaultPiCompaction;
  }

  // SAFETY: Pi keeps one account, so the daemon holds one model runtime; it is created on first use and kept for the daemon's life.
  account(agentAccountId: string): PiAccountRuntime {
    let account = this.accounts.get(agentAccountId);

    if (!account) {
      account = new PiAccountRuntime(this, agentAccountId);
      this.accounts.set(agentAccountId, account);
    }

    return account;
  }

  providerAccounts(agentAccountId: string): ProviderAccounts {
    let accounts = this.providerAccountsOf.get(agentAccountId);

    if (!accounts) {
      accounts = new ProviderAccounts(this.options.database, agentAccountId);
      this.providerAccountsOf.set(agentAccountId, accounts);
    }

    return accounts;
  }

  credentials(agentAccountId: string): CredentialStore {
    return new ChefCredentialStore(
      this.options.database,
      this.options.secrets,
      this.providerAccounts(agentAccountId),
    );
  }

  // SAFETY: a resume token is a session file in Chef's own session directory; anything else (a Pi CLI session in ~/.pi) is refused, never opened.
  sessionFile(token: string): string {
    const file = resolve(this.paths.sessionDir, token);
    const inside = relative(this.paths.sessionDir, file);

    if (!inside || inside.startsWith("..") || isAbsolute(inside))
      throw new PiUnavailableError(
        "This Pi conversation was saved outside Chef, so Chef can't continue it. Start a new Thread.",
      );

    return file;
  }
}
