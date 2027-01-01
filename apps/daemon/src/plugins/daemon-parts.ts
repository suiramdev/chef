import type { DaemonSafeMode, PluginDaemonPart } from "@chef/domain";
import type { AgentTool, PluginAccess } from "@usechef/plugin-sdk/daemon";
import { log } from "evlog";

import { DaemonPart, type DaemonPartFile, type DaemonPartServices } from "./daemon-part";
import { errorMessage, PluginError } from "./errors";
import { applyDaemonOverrides } from "./overrides";
import { StartGuard } from "./start-guard";

export interface DaemonPartsOptions extends DaemonPartServices {
  readonly dataDirectory: string;
  readonly safeMode: boolean;
}

export interface PluginTool extends Pick<
  AgentTool,
  "name" | "label" | "description" | "parameters"
> {
  readonly plugin: string;
  readonly run: (input: unknown, signal: AbortSignal) => Promise<string>;
}

type Failure = { readonly digest: string; readonly message: string };

const closeLimit = 5_000;

const samePart = (a: DaemonPartFile, b: DaemonPartFile) =>
  a.id === b.id &&
  a.file === b.file &&
  a.digest === b.digest &&
  a.name === b.name &&
  a.version === b.version;

export class DaemonParts {
  private readonly guard: StartGuard;
  private wanted: ReadonlyArray<DaemonPartFile> = [];
  private parts: ReadonlyArray<DaemonPart> = [];
  private overrides = new Map<string, PluginDaemonPart["overrides"]>();
  private readonly failures = new Map<string, Failure>();
  private readonly retiring = new Map<string, Promise<void>>();
  private queue: Promise<void> = Promise.resolve();
  private off: DaemonSafeMode | null;
  private closed = false;

  constructor(private readonly options: DaemonPartsOptions) {
    this.guard = new StartGuard(options.dataDirectory);
    this.off = options.safeMode ? { reason: "requested", plugin: null } : this.guard.tripped;

    if (this.off) log.warn({ action: "plugin_daemon_parts_off", ...this.off });
  }

  get safeMode(): DaemonSafeMode | null {
    return this.off;
  }

  get revision(): string {
    return JSON.stringify([this.off, this.parts.map(({ part }) => part), [...this.failures]]);
  }

  state(id: string): PluginDaemonPart {
    const part = this.parts.find((item) => item.part.id === id);
    const failure = this.failures.get(id);
    const [background] = part?.backgroundProblems.values() ?? [];

    return {
      running: part !== undefined,
      problem: failure
        ? part
          ? `Its new version didn't start, so the previous one keeps running. ${failure.message}`
          : `Its daemon part didn't start. ${failure.message}`
        : (background ?? null),
      overrides: this.overrides.get(id) ?? [],
    };
  }

  running(id: string): DaemonPartFile | undefined {
    return this.parts.find((item) => item.part.id === id)?.part;
  }

  sync(wanted: ReadonlyArray<DaemonPartFile>): Promise<void> {
    return this.serial(() => {
      this.wanted = wanted;

      return this.reload();
    });
  }

  setSafeMode(on: boolean): Promise<void> {
    return this.serial(() => {
      this.off = on ? { reason: "requested", plugin: null } : null;
      this.failures.clear();

      return this.reload();
    });
  }

  async call(
    id: string,
    method: string,
    input: string,
    allowed: (access: PluginAccess) => boolean,
  ): Promise<string | undefined> {
    const part = this.parts.find((item) => item.part.id === id);

    if (!part) throw new PluginError(`${id} isn't running.`, undefined, "plugin-unavailable");

    return part.call(method, input, allowed);
  }

  agentTools(): ReadonlyArray<PluginTool> {
    return this.parts.flatMap((part) =>
      [...part.tools.values()].map((tool) => ({
        ...tool,
        plugin: part.part.name,
        run: async (input: unknown, signal: AbortSignal) => {
          const running = this.parts.find((item) => item.part.id === part.part.id);

          if (!running)
            throw new PluginError(
              `${part.part.name} isn’t available. It’s off.`,
              undefined,
              "plugin-unavailable",
            );

          return running.runTool(tool.name, input, signal);
        },
      })),
    );
  }

  skillFolders(): ReadonlyArray<string> {
    return this.parts.flatMap(({ skillFolders }) => skillFolders);
  }

  forget(id: string): void {
    for (const part of this.parts) if (part.part.id === id) part.forget();
  }

  daemonReady(): void {
    this.guard.daemonReady();
  }

  async close(): Promise<void> {
    this.closed = true;
    applyDaemonOverrides([]);
    const { parts } = this;

    this.parts = [];

    for (const part of parts) part.stopWork();

    const stopped = Promise.all([...parts.map((part) => part.retire()), ...this.retiring.values()]);

    const limit = Promise.withResolvers<void>();
    const timer = setTimeout(limit.resolve, closeLimit);

    await Promise.race([stopped, limit.promise]);
    clearTimeout(timer);
    this.guard.close();
  }

  private async reload(): Promise<void> {
    if (this.closed) return;
    const next: DaemonPart[] = [];

    for (const wanted of this.off ? [] : this.wanted) {
      const current = this.parts.find((item) => item.part.id === wanted.id);
      const failure = this.failures.get(wanted.id);

      if (current && samePart(current.part, wanted)) {
        this.failures.delete(wanted.id);
        next.push(current);

        continue;
      }

      if (failure?.digest === wanted.digest) {
        if (current) next.push(current);

        continue;
      }

      this.guard.starting(wanted.id);

      try {
        next.push(await DaemonPart.load(wanted, this.options));
        this.failures.delete(wanted.id);
        log.info({ action: "plugin_daemon_part_started", id: wanted.id });
      } catch (cause) {
        this.failures.set(wanted.id, { digest: wanted.digest, message: errorMessage(cause) });
        log.warn({
          action: "plugin_daemon_part_failed",
          id: wanted.id,
          error: errorMessage(cause),
        });

        if (current) next.push(current);
      }
    }

    if (this.closed) {
      await Promise.all(
        next.filter((part) => !this.parts.includes(part)).map((part) => part.retire()),
      );

      return;
    }

    for (const id of this.failures.keys())
      if (!this.wanted.some((wanted) => wanted.id === id)) this.failures.delete(id);

    const states = applyDaemonOverrides(next.map((part) => part.registrations));
    const previous = this.parts;

    this.parts = next;
    this.overrides = new Map(next.map((part, index) => [part.part.id, states[index] ?? []]));

    for (const part of previous) if (!next.includes(part)) this.retire(part);

    for (const part of next) if (!previous.includes(part)) this.startBackground(part);

    this.guard.loaded();
  }

  private retire(part: DaemonPart): void {
    const { id } = part.part;
    const before = this.retiring.get(id) ?? Promise.resolve();
    const retired = before.then(() => part.retire());

    this.retiring.set(id, retired);
    void retired.then(() => {
      if (this.retiring.get(id) === retired) this.retiring.delete(id);
      log.info({ action: "plugin_daemon_part_stopped", id });
    });
  }

  private startBackground(part: DaemonPart): void {
    const before = this.retiring.get(part.part.id);

    if (before) void before.then(() => part.startBackground());
    else part.startBackground();
  }

  private serial(run: () => Promise<void>): Promise<void> {
    const next = this.queue.then(run);

    this.queue = next.catch(() => undefined);

    return next;
  }
}
