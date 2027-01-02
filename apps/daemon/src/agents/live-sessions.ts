import { createHash } from "node:crypto";

import { Effect, Exit, Option, Scope } from "effect";
import { log } from "evlog";

import type { EngineDriver, EngineError, EngineSession, OpenSessionInput } from "../engines/engine";
import type {
  AgentCollaborators,
  AgentEffortControl,
  AgentMissions,
  AgentMessages,
  AgentRuleProposals,
  AgentSubagents,
  AgentToolReply,
} from "./request";

// SAFETY: an unused session still holds its MCP server processes and its transcript in memory, so it closes after this long without a turn.
const defaultIdleMs = 10 * 60_000;

// SAFETY: bounds how many idle sessions, and their MCP server processes, the daemon keeps at once; the least recently used one closes first.
const defaultCapacity = 8;

const defaultIdleTranscriptBytes = 50 * 1024 * 1024;

export interface SessionOwner {
  readonly threadId: string;
  readonly missionId: string | null;
  readonly agent?: string;
  readonly compacted?: () => Promise<void>;
}

export interface SessionKeep extends SessionOwner {
  readonly sessions: LiveSessions;
}

interface RunBindings {
  effortControl?: AgentEffortControl;
  missions?: AgentMissions;
  messages?: AgentMessages;
  collaborators?: AgentCollaborators;
  subagents?: AgentSubagents;
  ruleProposals?: AgentRuleProposals;
}

interface Entry {
  readonly key: string;
  readonly threadId: string;
  readonly missionId: string | null;
  readonly agent: string | undefined;
  readonly fingerprint: string;
  readonly scope: Scope.Closeable;
  readonly bindings: RunBindings;
  session: EngineSession | undefined;
  leased: boolean;
  stale: boolean;
  compacting: boolean;
  closing: Promise<void> | undefined;
  lastUsed: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const tokenOf = (session: EngineSession) =>
  Effect.map(session.resumeToken, (token) =>
    Option.getOrNull(Option.map(token, ({ value }) => value)),
  );

const ended = (text: string): Promise<AgentToolReply> => Promise.resolve({ text, isError: true });

// SAFETY: the effort, create_mission, messaging, collaborator and sub-agent tools are built once per session, but each run brings its own; they forward to whichever run holds the session now.

const forwardedMissions = (bindings: RunBindings): AgentMissions => ({
  start: (request) =>
    bindings.missions?.start(request) ?? ended("The run that could start Missions has ended."),
  handOff: (request) =>
    bindings.missions?.handOff(request) ?? ended("The run that could hand off Missions has ended."),
  takeOver: (request) =>
    bindings.missions?.takeOver(request) ??
    ended("The run that could take over Missions has ended."),
});

const forwardedMessages = (bindings: RunBindings): AgentMessages => ({
  toAgent: (request) =>
    bindings.messages?.toAgent(request) ?? ended("The run that could message agents has ended."),
  toMission: (request) =>
    bindings.messages?.toMission(request) ??
    ended("The run that could message Missions has ended."),
});

const forwardedCollaborators = (bindings: RunBindings): AgentCollaborators => ({
  ask: (agent) =>
    bindings.collaborators?.ask(agent) ??
    ended("The run that could ask mentioned agents has ended."),
});

const forwardedSubagents = (bindings: RunBindings): AgentSubagents => ({
  run: (tasks, callId, signal) =>
    bindings.subagents?.run(tasks, callId, signal) ??
    ended("The run that could start sub-agents has ended."),
  begin: (callId, index, task) => bindings.subagents?.begin(callId, index, task),
  release: (callId) => bindings.subagents?.release(callId),
});

const forwardedRuleProposals = (bindings: RunBindings): AgentRuleProposals => ({
  propose: (rule) =>
    bindings.ruleProposals?.propose(rule) ?? ended("The run that could propose rules has ended."),
});

const keyOf = (owner: SessionOwner) =>
  owner.agent === undefined ? owner.threadId : `${owner.threadId}\u0000${owner.agent}`;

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
        account: input.runtime.agentAccountId,
        environment: Object.entries(input.environment)
          .filter(([, value]) => value !== undefined)
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
        cwd: input.workspace.cwd,
        protectedDirectories: input.workspace.protectedDirectories ?? [],
        model: input.options.model,
        mcp: input.mcp ?? null,
        skills: input.skills ?? null,
        agentManager: input.agentManager !== undefined,
        missions: input.missions !== undefined,
        messages: input.messages !== undefined,
        collaborators: input.collaborators !== undefined,
        subagents: input.subagents !== undefined,
        credentials: input.credentials?.holderId ?? null,
        rules: input.rules !== undefined,
        ruleProposals: input.ruleProposals !== undefined,
        agentSkills: input.agentSkills ?? null,
        systemPrompt: input.systemPrompt ?? null,
        instructions: input.instructions ?? null,
        interfaces: input.interfaces
          ? { reference: input.interfaces.reference, limit: input.interfaces.limit }
          : null,
        tools: input.tools ?? null,
        schema: input.schema ?? null,
        effortControl: input.effortControl !== undefined,
        messaging: input.messaging ?? false,
      }),
    )
    .digest("hex");

// SAFETY: keeps each thread's engine session open between its runs, so a later message skips the engine's setup (resources, transcript, extensions, MCP connections). A session serves one run at a time; it closes when it idles out, fails, no longer matches the run, or its thread is rewound or deleted, and when the daemon stops.
export class LiveSessions {
  private readonly entries = new Map<string, Entry>();
  private readonly idleMs: number;
  private readonly capacity: number;
  private readonly idleTranscriptBytes: number;
  private readonly compactionChanged: () => void;
  private closed = false;

  constructor(
    options: {
      readonly idleMs?: number;
      readonly capacity?: number;
      readonly idleTranscriptBytes?: number;
      readonly compactionChanged?: () => void;
    } = {},
  ) {
    this.idleMs = options.idleMs ?? defaultIdleMs;
    this.capacity = options.capacity ?? defaultCapacity;
    this.idleTranscriptBytes = options.idleTranscriptBytes ?? defaultIdleTranscriptBytes;
    this.compactionChanged = options.compactionChanged ?? (() => undefined);
  }

  compactingThreadIds(): string[] {
    return [...this.entries.values()].flatMap(({ compacting, agent, threadId }) =>
      compacting && agent === undefined ? [threadId] : [],
    );
  }

  // SAFETY: the returned session belongs to the caller's scope for one run; closing that scope hands it back instead of closing it.
  lease(
    owner: SessionOwner,
    driver: EngineDriver,
    input: OpenSessionInput,
  ): Effect.Effect<EngineSession, EngineError, Scope.Scope> {
    return Effect.gen({ self: this }, function* () {
      const fingerprint = fingerprintOf(driver, input);
      const resume = Option.getOrUndefined(input.resume);
      const key = keyOf(owner);
      const current = this.entries.get(key);

      // SAFETY: a thread runs one turn at a time; should a second run arrive anyway, it gets a session of its own that closes with it.
      if (this.closed || current?.leased) return yield* driver.openSession(input);

      if (current) {
        const session = yield* this.usable(current);

        if (
          session &&
          current.fingerprint === fingerprint &&
          resume?.resumeAt === undefined &&
          (resume?.value ?? null) === (yield* tokenOf(session)) &&
          (yield* session.contextCurrent)
        ) {
          this.take(current, input);
          yield* Effect.addFinalizer(() => this.release(current, owner));

          if (input.options.effort && session.setOptions)
            yield* session.setOptions({ model: null, effort: input.options.effort });

          return session;
        }

        yield* this.drop(current);
      }

      const entry: Entry = {
        key,
        threadId: owner.threadId,
        missionId: owner.missionId,
        agent: owner.agent,
        fingerprint,
        scope: yield* Scope.make(),
        bindings: {},
        session: undefined,
        leased: false,
        stale: false,
        compacting: false,
        closing: undefined,
        lastUsed: Date.now(),
        timer: undefined,
      };

      this.entries.set(key, entry);
      this.take(entry, input);
      // SAFETY: registered before opening, so a Stop that abandons the opening still closes what it started.
      yield* Effect.addFinalizer(() => this.release(entry, owner));

      const session = yield* driver
        .openSession({
          ...input,
          effortControl: input.effortControl && forwardedEffortControl(entry.bindings),
          missions: input.missions && forwardedMissions(entry.bindings),
          messages: input.messages && forwardedMessages(entry.bindings),
          collaborators: input.collaborators && forwardedCollaborators(entry.bindings),
          subagents: input.subagents && forwardedSubagents(entry.bindings),
          ruleProposals: input.ruleProposals && forwardedRuleProposals(entry.bindings),
          onCompacting: (compacting) => {
            if (entry.compacting === compacting) return;

            entry.compacting = compacting;
            this.compactionChanged();
          },
        })
        .pipe(Scope.provide(entry.scope));

      entry.session = session;

      return session;
    });
  }

  discard(threadId: string): Promise<void> {
    return this.retire([...this.entries.values()].filter((entry) => entry.threadId === threadId));
  }

  discardMissions(missionIds: ReadonlyArray<string>): Promise<void> {
    const wanted = new Set(missionIds);

    return this.retire(
      [...this.entries.values()].filter(
        (entry) => entry.missionId !== null && wanted.has(entry.missionId),
      ),
    );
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
    entry.bindings.effortControl = input.effortControl;
    entry.bindings.missions = input.missions;
    entry.bindings.messages = input.messages;
    entry.bindings.collaborators = input.collaborators;
    entry.bindings.subagents = input.subagents;
    entry.bindings.ruleProposals = input.ruleProposals;
  }

  private usable(entry: Entry): Effect.Effect<EngineSession | undefined> {
    return Effect.gen(function* () {
      const session = entry.session;

      return !entry.stale && !entry.closing && session && (yield* session.reusable)
        ? session
        : undefined;
    });
  }

  private release(entry: Entry, owner: SessionOwner): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      entry.leased = false;
      entry.bindings.effortControl = undefined;
      entry.bindings.missions = undefined;
      entry.bindings.messages = undefined;
      entry.bindings.collaborators = undefined;
      entry.bindings.subagents = undefined;
      entry.bindings.ruleProposals = undefined;

      const keep =
        !this.closed &&
        this.entries.get(entry.key) === entry &&
        (yield* this.usable(entry)) !== undefined;

      if (!keep) return yield* this.drop(entry);

      entry.lastUsed = Date.now();
      entry.timer = setTimeout(() => void this.retire([entry]), this.idleMs);
      entry.timer.unref();

      const idle = this.idle().sort((left, right) => left.lastUsed - right.lastUsed);

      yield* Effect.forEach(idle.slice(0, Math.max(0, idle.length - this.capacity)), (oldest) =>
        this.drop(oldest),
      );

      this.compact(entry, owner);
    });
  }

  private compact(entry: Entry, owner: SessionOwner) {
    const compactIdle = entry.closing ? undefined : entry.session?.compactIdle;

    void Effect.runPromise(compactIdle ?? Effect.succeed(false))
      .then((compacted) => (compacted ? owner.compacted?.() : undefined))
      .catch((cause: unknown) =>
        log.warn({ action: "background_compaction_failed", error: String(cause) }),
      )
      .then(() => this.limitTranscripts())
      .catch((cause: unknown) =>
        log.warn({ action: "idle_session_close_failed", error: String(cause) }),
      );
  }

  private idle(): Entry[] {
    return [...this.entries.values()].filter((entry) => !entry.leased && !entry.closing);
  }

  private async limitTranscripts(): Promise<void> {
    const sizes = await Promise.all(
      this.idle().map(async (entry) => ({
        entry,
        bytes: await Effect.runPromise(entry.session?.transcriptBytes ?? Effect.succeed(0)),
      })),
    );

    const idle = sizes
      .filter(({ entry }) => !entry.leased && !entry.closing && !entry.compacting)
      .sort((left, right) => right.bytes - left.bytes);

    let held = idle.reduce((total, { bytes }) => total + bytes, 0);
    const oversized: Entry[] = [];

    for (const { entry, bytes } of idle) {
      if (held <= this.idleTranscriptBytes) break;
      held -= bytes;
      oversized.push(entry);
    }

    await this.retire(oversized);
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
