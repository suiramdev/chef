import { createHash } from "node:crypto";

import { Effect, Exit, Option, Scope } from "effect";

import type { EngineDriver, EngineError, EngineSession, OpenSessionInput } from "../engines/engine";
import type { AgentDelegate, AgentEffortControl, AgentToolReply } from "./request";

// SAFETY: an unused session still holds its MCP server processes and its transcript in memory, so it closes after this long without a turn.
const defaultIdleMs = 10 * 60_000;

// SAFETY: bounds how many idle sessions, and their MCP server processes, the daemon keeps at once; the least recently used one closes first.
const defaultCapacity = 8;

export interface SessionKeep {
  readonly sessions: LiveSessions;
  // SAFETY: the thread the session belongs to; one thread keeps at most one session.
  readonly key: string;
  // SAFETY: the Mission holding the thread, so deleting a Mission closes its threads' sessions.
  readonly group: string;
}

interface RunBindings {
  delegate?: AgentDelegate;
  effortControl?: AgentEffortControl;
}

interface Entry {
  readonly key: string;
  readonly group: string;
  readonly fingerprint: string;
  readonly scope: Scope.Closeable;
  readonly bindings: RunBindings;
  session: EngineSession | undefined;
  token: string | null;
  leased: boolean;
  stale: boolean;
  closing: Promise<void> | undefined;
  lastUsed: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const ended = (text: string): Promise<AgentToolReply> => Promise.resolve({ text, isError: true });

// SAFETY: the delegate and effort tools are built once per session, but each run brings its own; they forward to whichever run holds the session now.
const forwardedDelegate = (bindings: RunBindings, delegate: AgentDelegate): AgentDelegate => ({
  description: delegate.description,
  autoEffortLevels: delegate.autoEffortLevels,
  run: (mission, tools, signal, effort) =>
    bindings.delegate?.run(mission, tools, signal, effort) ??
    ended("The run that could delegate has ended."),
});

const forwardedEffortControl = (bindings: RunBindings): AgentEffortControl => ({
  request: (direction, reason) =>
    bindings.effortControl?.request(direction, reason) ?? ended("This turn has ended."),
});

// SAFETY: everything fixed when the engine opens a session; a run asking for anything else gets a new session. The digest keeps no copy of the account environment's secrets.
const fingerprintOf = (driver: EngineDriver, input: OpenSessionInput) =>
  createHash("sha256")
    .update(
      JSON.stringify({
        engine: driver.kind,
        account: input.pi.agentAccountId,
        environment: Object.entries(input.environment)
          .filter(([, value]) => value !== undefined)
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
        cwd: input.workspace.cwd,
        protectedDirectories: input.workspace.protectedDirectories ?? [],
        model: input.options.model,
        mcp: input.mcp ?? null,
        systemPrompt: input.systemPrompt ?? null,
        tools: input.tools ?? null,
        schema: input.schema ?? null,
        delegate: input.delegate
          ? {
              description: input.delegate.description,
              autoEffortLevels: input.delegate.autoEffortLevels ?? null,
            }
          : null,
        effortControl: input.effortControl !== undefined,
      }),
    )
    .digest("hex");

// SAFETY: keeps each thread's engine session open between its runs, so a later message skips the engine's setup (resources, transcript, extensions, MCP connections). A session serves one run at a time; it closes when it idles out, fails, no longer matches the run, or its thread is rewound or deleted, and when the daemon stops.
export class LiveSessions {
  private readonly entries = new Map<string, Entry>();
  private readonly idleMs: number;
  private readonly capacity: number;
  private closed = false;

  constructor(options: { readonly idleMs?: number; readonly capacity?: number } = {}) {
    this.idleMs = options.idleMs ?? defaultIdleMs;
    this.capacity = options.capacity ?? defaultCapacity;
  }

  // SAFETY: the returned session belongs to the caller's scope for one run; closing that scope hands it back instead of closing it.
  lease(
    keep: SessionKeep,
    driver: EngineDriver,
    input: OpenSessionInput,
  ): Effect.Effect<EngineSession, EngineError, Scope.Scope> {
    return Effect.gen({ self: this }, function* () {
      const fingerprint = fingerprintOf(driver, input);
      const resume = Option.getOrUndefined(input.resume);
      const current = this.entries.get(keep.key);

      // SAFETY: a thread runs one turn at a time; should a second run arrive anyway, it gets a session of its own that closes with it.
      if (this.closed || current?.leased) return yield* driver.openSession(input);

      if (current) {
        const reusable =
          !current.stale &&
          !current.closing &&
          current.session !== undefined &&
          current.fingerprint === fingerprint &&
          resume?.resumeAt === undefined &&
          (resume?.value ?? null) === current.token &&
          (yield* current.session.reusable);

        if (reusable && current.session) {
          const session = current.session;

          this.take(current, input);
          yield* Effect.addFinalizer(() => this.release(current));

          if (input.options.effort && session.setOptions)
            yield* session.setOptions({ model: null, effort: input.options.effort });

          return session;
        }

        yield* this.drop(current);
      }

      const entry: Entry = {
        key: keep.key,
        group: keep.group,
        fingerprint,
        scope: yield* Scope.make(),
        bindings: {},
        session: undefined,
        token: null,
        leased: false,
        stale: false,
        closing: undefined,
        lastUsed: Date.now(),
        timer: undefined,
      };

      this.entries.set(keep.key, entry);
      this.take(entry, input);
      // SAFETY: registered before opening, so a Stop that abandons the opening still closes what it started.
      yield* Effect.addFinalizer(() => this.release(entry));

      const session = yield* driver
        .openSession({
          ...input,
          delegate: input.delegate && forwardedDelegate(entry.bindings, input.delegate),
          effortControl: input.effortControl && forwardedEffortControl(entry.bindings),
        })
        .pipe(Scope.provide(entry.scope));

      entry.session = session;
      entry.token = Option.getOrNull(Option.map(yield* session.resumeToken, ({ value }) => value));

      return session;
    });
  }

  // SAFETY: a session in use closes once its run hands it back.
  discard(key: string): Promise<void> {
    const entry = this.entries.get(key);

    return entry ? this.retire([entry]) : Promise.resolve();
  }

  discardGroups(groups: ReadonlyArray<string>): Promise<void> {
    const wanted = new Set(groups);

    return this.retire([...this.entries.values()].filter((entry) => wanted.has(entry.group)));
  }

  // SAFETY: what an engine loads when it opens a session (MCP servers, extensions, skills) changed; every session reopens before its next run so the run sees the change.
  refresh(): Promise<void> {
    return this.retire([...this.entries.values()]);
  }

  close(): Promise<void> {
    this.closed = true;

    return this.refresh();
  }

  private take(entry: Entry, input: OpenSessionInput) {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    entry.leased = true;
    entry.bindings.delegate = input.delegate;
    entry.bindings.effortControl = input.effortControl;
  }

  private release(entry: Entry): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      entry.leased = false;
      entry.bindings.delegate = undefined;
      entry.bindings.effortControl = undefined;

      const keep =
        !this.closed &&
        !entry.stale &&
        !entry.closing &&
        this.entries.get(entry.key) === entry &&
        entry.session !== undefined &&
        (yield* entry.session.reusable);

      if (!keep) return yield* this.drop(entry);

      entry.lastUsed = Date.now();
      entry.timer = setTimeout(() => void this.retire([entry]), this.idleMs);
      entry.timer.unref();

      const idle = [...this.entries.values()]
        .filter((candidate) => !candidate.leased && !candidate.closing)
        .sort((left, right) => left.lastUsed - right.lastUsed);

      yield* Effect.forEach(idle.slice(0, Math.max(0, idle.length - this.capacity)), (oldest) =>
        this.drop(oldest),
      );
    });
  }

  private retire(entries: ReadonlyArray<Entry>): Promise<void> {
    for (const entry of entries) entry.stale = true;

    return Effect.runPromise(
      Effect.forEach(
        entries.filter((entry) => !entry.leased),
        (entry) => this.drop(entry),
        {
          concurrency: "unbounded",
          discard: true,
        },
      ),
    );
  }

  // SAFETY: every caller waits for the one close, so a run never opens the thread's next session while the previous one still shuts down on the same transcript; the close goes on even if a caller is interrupted.
  private drop(entry: Entry): Effect.Effect<void> {
    return Effect.promise(() => {
      if (!entry.closing) {
        clearTimeout(entry.timer);
        entry.closing = Effect.runPromise(Scope.close(entry.scope, Exit.void)).finally(() => {
          if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key);
        });
      }

      return entry.closing;
    });
  }
}
