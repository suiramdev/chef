import { join, relative, resolve, sep } from "node:path";

import type { Database } from "@chef/database";
import type { PiExtensionCatalog, PiExtensionEntry } from "@chef/domain";
import type * as PiSdk from "@earendil-works/pi-coding-agent";
import { log } from "evlog";

import { loadPiSdk, openPiDirectory } from "./engines/pi/PiRuntime";

export class PiExtensionError extends Error {
  constructor(
    message: string,
    readonly field?: "path",
  ) {
    super(message);
  }
}

export interface PiExtensionsOptions {
  readonly dataDirectory: string;
  readonly database: Pick<Database, "piExtensions" | "setPiExtensionEnabled">;
}

const posix = (path: string) => (sep === "/" ? path : path.replaceAll(sep, "/"));

// SAFETY: extensions live in Chef's own Pi agent directory (<data>/pi/agent/extensions), the exact global location Pi discovers for the agent directory Chef claims through PI_CODING_AGENT_DIR; discovery is Pi's own (files, folder indexes, package.json manifests), a project's .pi/extensions never loads because project trust stays off, and disabled entries are injected as Pi's native "-path" settings overrides so their code is filtered out before it ever executes.
export class PiExtensions {
  readonly directory: string;

  private readonly agentDir: string;

  constructor(private readonly options: PiExtensionsOptions) {
    const { agentDir } = openPiDirectory(options.dataDirectory);

    this.agentDir = agentDir;
    this.directory = join(agentDir, "extensions");
  }

  catalog(): Promise<PiExtensionCatalog> {
    return this.discover().then((extensions) => ({ directory: this.directory, extensions }));
  }

  async setEnabled(path: string, enabled: boolean): Promise<PiExtensionCatalog> {
    const target = resolve(path);

    const found = (await this.discover()).find((entry) => entry.path === target);

    if (!found)
      throw new PiExtensionError(
        "No Pi extension lives at this path anymore. Refresh the list and try again.",
        "path",
      );

    await this.options.database.setPiExtensionEnabled(target, enabled);

    log.info({ action: "pi_extension_toggled", name: found.name, enabled });

    return this.catalog();
  }

  // SAFETY: consumed by the Pi runtime when it opens a session; patterns are relative to the agent directory, which is the base Pi matches discovered global extensions against.
  async disabledPatterns(): Promise<readonly string[]> {
    const stored = await this.options.database.piExtensions();

    return stored
      .filter((entry) => !entry.enabled)
      .map((entry) => `-${posix(relative(this.agentDir, entry.path))}`);
  }

  private async discover(): Promise<ReadonlyArray<PiExtensionEntry>> {
    let sdk: typeof PiSdk;

    try {
      sdk = await loadPiSdk();
    } catch (cause: unknown) {
      throw new PiExtensionError(
        `Pi couldn't start, so its extensions can't be listed. ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    }

    const stored = new Map(
      (await this.options.database.piExtensions()).map((entry) => [
        resolve(entry.path),
        entry.enabled,
      ]),
    );

    // SAFETY: resolution only lists discovered paths with Pi's own layout rules; it never imports extension code, so listing stays safe with disabled or broken entries on disk.
    const settingsManager = sdk.SettingsManager.inMemory({}, { projectTrusted: false });
    const packages = new sdk.DefaultPackageManager({
      cwd: this.directory,
      agentDir: this.agentDir,
      settingsManager,
    });

    const resolved = await packages.resolve();

    return resolved.extensions
      .filter((entry) => entry.metadata.scope === "user")
      .map((entry): PiExtensionEntry => {
        const path = resolve(entry.path);
        // SAFETY: an extension is named after its own entry under the folder: a file (minus its extension) or a folder, whichever index or manifest entry Pi resolved inside it.
        const [top = path] = relative(this.directory, path).split(sep);

        return {
          name: top.replace(/\.(ts|js|mjs|cjs)$/i, ""),
          path,
          enabled: stored.get(path) ?? true,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
