import { join, relative, resolve, isAbsolute } from "node:path";

import type { CredentialStore, Provider } from "@earendil-works/pi-ai";

import type { SecretStore } from "../../shared/secrets";
import { skillLocation } from "../../skills/catalog";
import { PiAccountRuntime } from "./account-runtime";
import { type PiCredentialDatabase, ChefCredentialStore } from "./credential-store";
import type { PiMcpHost } from "./mcp";
import { openPiDirectory, PiUnavailableError } from "./sdk";
import { defaultStallWatch, type StallWatch } from "./stream-watchdog";

export interface PiRuntimeOptions {
  readonly dataDirectory: string;
  readonly database: PiCredentialDatabase;
  readonly secrets: SecretStore;
  readonly nativeProviders?: ReadonlyArray<Provider>;
  readonly mcp?: PiMcpHost;
  readonly extensions?: PiExtensionsHost;
  readonly stallWatch?: StallWatch;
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
    readonly skillsDir: string;
    readonly builtinSkillsDir: string;
  };

  readonly nativeProviders: ReadonlyArray<Provider>;
  readonly mcp: PiMcpHost | undefined;
  readonly extensions: PiExtensionsHost | undefined;
  readonly stallWatch: StallWatch;
  private readonly accounts = new Map<string, PiAccountRuntime>();

  constructor(private readonly options: PiRuntimeOptions) {
    const { root, agentDir } = openPiDirectory(options.dataDirectory);
    const skills = skillLocation(options.dataDirectory);

    this.paths = {
      root,
      agentDir,
      sessionDir: join(root, "sessions"),
      modelsPath: join(root, "models.json"),
      discoveredModelsPath: join(root, "discovered-models.json"),
      skillsDir: skills.directory,
      builtinSkillsDir: skills.builtinDirectory,
    };

    this.nativeProviders = options.nativeProviders ?? [];
    this.mcp = options.mcp;
    this.extensions = options.extensions;
    this.stallWatch = options.stallWatch ?? defaultStallWatch;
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

  credentials(agentAccountId: string): CredentialStore {
    return new ChefCredentialStore(this.options.database, this.options.secrets, agentAccountId);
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
