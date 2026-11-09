import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { Database } from "@chef/database";
import {
  defaultMissionLayout,
  defaultMissionName,
  emptyMissionLayout,
  type ThreadStatus,
  type MessageAttachment,
  type Project,
  type PromptQueue as PromptQueueView,
  type Mission,
  type MissionActivity,
} from "@chef/domain";
import type { MessageDelivery, SendMessageCommand, StartMissionCommand } from "@chef/protocol";
import { Effect, Option } from "effect";

import { AgentAccountManager, type ResolvedAgentAccount } from "./agent-accounts";
import { runEngineTurn, type AgentImage } from "./agents";
import { unsupportedEngineOption, type RequestedEngineOptions } from "./engines/EngineOptions";
import { EngineRegistry } from "./engines/EngineRegistry";
import { attempt, runPromise } from "./errors";
import { withoutGitEnvironment } from "./processes";
import { RepositoryError } from "./projects";
import { AttachmentService } from "./threads/AttachmentService";
import type { Coalescing } from "./threads/EventProjector";
import { makeGenerate } from "./threads/Generation";
import { PromptAssembler } from "./threads/PromptAssembler";
import { PromptQueue } from "./threads/PromptQueue";
import { RunService, type ThreadCallbacks } from "./threads/RunService";
import { acquireWorkspaces } from "./threads/Workspaces";

export type { LiveRun } from "./threads/RunService";

function git(directory: string, args: string[], signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn("git", ["-C", directory, ...args], {
    env: {
      ...withoutGitEnvironment(process.env),
      GIT_TERMINAL_PROMPT: "0",
    },
    stdio: ["ignore", "pipe", "ignore"],
    detached: process.platform !== "win32",
  });

  let stdout = "";
  let failure: Error | undefined;
  const stop = () => {
    const pid = child.pid;

    if (pid === undefined) return;
    Effect.runSync(
      Effect.ignore(
        Effect.try(() => process.kill(process.platform === "win32" ? pid : -pid, "SIGKILL")),
      ),
    );
  };

  const timer = setTimeout(
    () => {
      failure = new Error("Git command timed out");
      stop();
    },
    signal ? 120000 : 5000,
  );

  signal?.addEventListener("abort", stop, { once: true });
  child.stdout.on("data", (data: Buffer) => {
    stdout += data.toString();
  });

  child.once("error", (error) => {
    failure = error;
  });

  child.once("close", (code) => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);

    if (signal?.aborted) reject(signal.reason);
    else if (failure || code !== 0) reject(failure ?? new Error("Git command failed"));
    else resolve(stdout.replace(/\r?\n$/, ""));
  });

  return promise;
}

// SAFETY: callers pass only folders Chef moved into its trash; Git prunes only worktrees whose folder is gone.
export function discardTrashedFolder(folder: string, signal: AbortSignal): Promise<void> {
  return runPromise(
    Effect.gen(function* () {
      const children = yield* attempt(() => readdir(folder, { withFileTypes: true })).pipe(
        Effect.orElseSucceed(() => []),
      );

      const repositories = new Set<string>();

      for (const child of children) {
        if (!child.isDirectory()) continue;
        const pointer = yield* attempt(() =>
          readFile(join(folder, child.name, ".git"), "utf8"),
        ).pipe(Effect.option);

        const gitDirectory = Option.getOrUndefined(pointer)?.match(/^gitdir: (.+)$/m)?.[1];

        if (gitDirectory && gitDirectory.startsWith("/"))
          repositories.add(dirname(dirname(gitDirectory)));
      }

      for (const repository of repositories)
        yield* attempt(() => git(repository, ["worktree", "prune"], signal)).pipe(Effect.ignore);

      yield* attempt(() => rm(folder, { recursive: true, force: true }));
    }),
  );
}

function assertEngineOptions(
  account: ResolvedAgentAccount["account"],
  options: RequestedEngineOptions,
): void {
  const driver = EngineRegistry.find(account.harnessId);
  const unsupported = driver ? unsupportedEngineOption(driver, options) : null;

  if (unsupported) throw unsupported;
}

export class ThreadError extends Error {
  constructor(
    message: string,
    readonly field?:
      | "prompt"
      | "account"
      | "project"
      | "repository"
      | "branch"
      | "context"
      | "attachment",
  ) {
    super(message);
  }
}

export class ThreadManager {
  private readonly attachments: AttachmentService;
  private readonly runs: RunService;
  private readonly queue = new PromptQueue();

  constructor(
    private readonly database: Database,
    private readonly dataDirectory: string,
    private readonly accounts: AgentAccountManager,
    private readonly callbacks: ThreadCallbacks,
    coalescing?: Coalescing,
  ) {
    this.attachments = new AttachmentService(database, dataDirectory);
    this.runs = new RunService({
      database,
      dataDirectory,
      callbacks,
      generate: makeGenerate(database),
      attachments: this.attachments,
      prompts: new PromptAssembler(database, dataDirectory),
      runTurn: runEngineTurn,
      coalescing,
      settled: (threadId, status) => this.settled(threadId, status),
    });
  }

  async start(command: StartMissionCommand): Promise<Mission> {
    const snapshot = await this.database.snapshot();
    const project = snapshot.projects.find((item) => item.id === command.projectId);

    if (!project) throw new ThreadError("This Project no longer exists.", "project");
    const agent = await this.accounts.resolve(command.agentAccountId);

    assertEngineOptions(agent.account, { effort: command.effort });

    const createdAt = new Date().toISOString();
    const mission: Mission = {
      id: randomUUID(),
      projectId: project.id,
      name: defaultMissionName,
      mode: command.mode,
      harnessId: agent.account.harnessId,
      agentAccountId: agent.account.id,
      model: command.model,
      effort: command.effort,
      effortAuto: command.effortAuto ?? false,
      approvalMode: command.approvalMode,
      workspaces: [],
      layout: defaultMissionLayout,
      lastActivityAt: createdAt,
      lastReadAt: createdAt,
      archivedAt: null,
    };

    const baseBranches = new Map(
      (command.baseBranches ?? []).map((item) => [item.repositoryId, item.branch] as const),
    );

    if (
      baseBranches.size !== (command.baseBranches ?? []).length ||
      [...baseBranches.keys()].some(
        (repositoryId) => !project.repositories.some((item) => item.id === repositoryId),
      )
    )
      throw new ThreadError("Choose one base branch per Repository of this Project.", "repository");

    if (!command.prompt.trim())
      return this.prepare(mission, project, baseBranches, command.branch?.trim());

    await this.runs.reserve(
      mission,
      project,
      agent,
      command.prompt,
      command.context,
      true,
      baseBranches,
    );

    return mission;
  }

  // SAFETY: a Mission started without a prompt only prepares its workspaces; the Mission is saved inside the acquisition so a failure leaves no worktree, branch or Mission behind.
  private async prepare(
    mission: Mission,
    project: Project,
    baseBranches: ReadonlyMap<string, string>,
    branch: string | undefined,
  ): Promise<Mission> {
    if (project.repositories.length === 0)
      throw new ThreadError("Enter a prompt to start the thread.", "prompt");

    if (mission.mode === "worktree" && !branch)
      throw new ThreadError("Name the branch for this Mission's worktrees.", "branch");

    let created = { ...mission, layout: emptyMissionLayout };

    await acquireWorkspaces({
      mission: created,
      project,
      repositoryIds: project.repositories.map((repository) => repository.id),
      branch: mission.mode === "worktree" ? branch! : null,
      baseBranches,
      dataDirectory: this.dataDirectory,
      signal: AbortSignal.timeout(10 * 60_000),
      save: async (workspaces) => {
        created = { ...created, workspaces };
        await this.database.createMission(created);
      },
    }).catch((cause: unknown) => {
      throw cause instanceof RepositoryError
        ? new ThreadError(cause.message, cause.field === "branch" ? "branch" : "repository")
        : new ThreadError(
            "Chef couldn't prepare this thread's workspaces. Check the Repositories and try again.",
            "repository",
          );
    });

    await this.callbacks.snapshotChanged();

    return created;
  }

  async send(command: SendMessageCommand): Promise<MessageDelivery> {
    const threadId = command.threadId ?? command.missionId;

    if (!this.runs.busy(threadId)) {
      await this.begin(command, true);

      return "started";
    }

    if (await this.steer(command, command.delivery === "steer" ? "requested" : "never"))
      return "steered";

    this.queue.add(command, await this.attachments.stagedMetadata(command.context.attachmentIds));
    await this.callbacks.snapshotChanged();
    this.drainIfIdle(threadId);

    return "queued";
  }

  queues(): PromptQueueView[] {
    return this.queue.view();
  }

  async removeQueued(threadId: string, promptId: string): Promise<void> {
    if (!this.queue.take(threadId, promptId))
      throw new ThreadError("This queued message was already sent or removed.");

    await this.callbacks.snapshotChanged();
  }

  async moveQueued(threadId: string, promptId: string, toIndex: number): Promise<void> {
    const moved = this.queue.move(threadId, promptId, toIndex);

    if (moved === "missing")
      throw new ThreadError("This queued message was already sent or removed.");

    if (moved === "moved") await this.callbacks.snapshotChanged();
  }

  async resumeQueued(threadId: string): Promise<void> {
    if (!this.queue.resume(threadId)) return;

    await this.callbacks.snapshotChanged();
    this.drainIfIdle(threadId);
  }

  async clearQueued(threadId: string): Promise<void> {
    if (this.queue.clear(threadId)) await this.callbacks.snapshotChanged();
  }

  async steerQueued(threadId: string, promptId: string): Promise<MessageDelivery> {
    const taken = this.queue.take(threadId, promptId);

    if (!taken) throw new ThreadError("This queued message was already sent or removed.");
    const { message, index, paused } = taken;

    const result = await (async () => {
      if (!this.runs.busy(threadId)) {
        await this.begin(message.command, false);

        return "started" as const;
      }

      if (!(await this.steer(message.command, "required")))
        throw new ThreadError("The agent can't take this message right now, so it stays queued.");

      return "steered" as const;
    })()
      .catch((cause: unknown) => {
        this.queue.restore(message, index, paused);

        throw cause;
      })
      .finally(() => this.callbacks.snapshotChanged());

    return result;
  }

  private async steer(
    command: SendMessageCommand,
    intent: "never" | "requested" | "required",
  ): Promise<boolean> {
    const { mission, project, agent } = await this.resolve(command);

    if (
      intent === "required" &&
      !EngineRegistry.find(agent.account.harnessId)?.capabilities.turns.steer
    )
      throw new ThreadError("This agent can't take messages mid-response.");

    const skills = await this.runs.validate(mission, project, command.prompt, command.context);

    return (
      intent !== "never" &&
      this.runs.steer(
        command.threadId ?? mission.id,
        project,
        command.prompt,
        command.context,
        skills,
      )
    );
  }

  private async resolve(
    command: SendMessageCommand,
  ): Promise<{ mission: Mission; project: Project; agent: ResolvedAgentAccount }> {
    const snapshot = await this.database.snapshot();
    const mission = snapshot.missions.find((item) => item.id === command.missionId);
    const project = snapshot.projects.find((item) => item.id === mission?.projectId);

    if (!mission || !project) throw new ThreadError("This Mission no longer exists.");
    await this.target(mission.id, command.threadId);

    if (!mission.harnessId)
      throw new ThreadError(
        "This historical Mission contains terminal Sessions, not an agent thread. Start a new thread in its Project.",
        "account",
      );

    if (!mission.agentAccountId)
      throw new ThreadError("This Mission's agent account is unavailable.", "account");

    const agent = await this.accounts.resolve(mission.agentAccountId);

    if (agent.account.harnessId !== mission.harnessId)
      throw new ThreadError("This Mission's agent account association is invalid.", "account");

    assertEngineOptions(agent.account, { effort: command.effort });

    return {
      mission: {
        ...mission,
        model: command.model,
        effort: command.effort,
        effortAuto: command.effortAuto ?? false,
        approvalMode: command.approvalMode,
      },
      project,
      agent,
    };
  }

  private begin(command: SendMessageCommand, resume: boolean): Promise<void> {
    const threadId = command.threadId ?? command.missionId;

    return this.runs.claim(threadId, async () => {
      const { mission, project, agent } = await this.resolve(command);

      await this.runs.reserve(
        mission,
        project,
        agent,
        command.prompt,
        command.context,
        false,
        new Map(),
        threadId,
      );

      if (resume) this.queue.resume(threadId);
      await this.callbacks.snapshotChanged();
    });
  }

  private settled(threadId: string, status: ThreadStatus): void {
    if (this.runs.closing) return;

    if (status === "completed") this.drainSoon(threadId);
    else if (this.queue.pause(threadId))
      void this.callbacks
        .snapshotChanged()
        .catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private drainIfIdle(threadId: string): void {
    if (!this.runs.busy(threadId)) this.drainSoon(threadId);
  }

  private drainSoon(threadId: string): void {
    void this.drain(threadId).catch((cause: unknown) => this.callbacks.reportError(cause));
  }

  private async drain(threadId: string): Promise<void> {
    if (this.runs.busy(threadId) || this.runs.closing) return;
    const message = this.queue.next(threadId);

    if (!message) return;

    await this.begin(message.command, true).catch(async (cause: unknown) => {
      this.queue.restore(message);

      if (!this.runs.busy(threadId)) {
        this.queue.pause(threadId);
        this.callbacks.reportError(cause);
      }

      await this.callbacks.snapshotChanged();
    });
  }

  async create(missionId: string): Promise<string> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    if (!mission.harnessId)
      throw new ThreadError(
        "This historical Mission contains terminal Sessions, not an agent thread. Start a new thread in its Project.",
        "account",
      );

    return this.database.createThread(missionId);
  }

  async target(missionId: string, threadId = missionId): Promise<string> {
    if ((await this.database.threadMission(threadId)) !== missionId)
      throw new ThreadError("This thread no longer belongs to the Mission.");

    return threadId;
  }

  async replay(missionId: string, threadId = missionId, after = 0) {
    const mission = (await this.database.snapshot()).missions.find((item) => item.id === missionId);

    if (!mission) throw new ThreadError("This Mission no longer exists.");
    await this.target(missionId, threadId);
    const replay = await this.database.threadReplay(threadId, after);

    return { mission, threadId, ...replay };
  }

  activity(): MissionActivity[] {
    return this.runs.activity();
  }

  // SAFETY: thread ids are unique across Missions, so a run is found by its thread alone.
  cancel(threadId: string): Promise<void> {
    return this.runs.cancel(threadId);
  }

  async respond(
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
  ): Promise<void> {
    return this.runs.respond(threadId, approvalId, decision, answers, scope);
  }

  async stageAttachment(input: {
    name: string;
    mediaType: string;
    data: string;
  }): Promise<MessageAttachment> {
    if (this.runs.closing) throw new ThreadError("The local service is shutting down.");

    return this.attachments.stageAttachment(input);
  }

  attachmentContent(
    missionId: string,
    attachmentId: string,
  ): Promise<{ attachment: MessageAttachment; data: string }> {
    return this.attachments.attachmentContent(missionId, attachmentId);
  }

  stagedAttachments(
    attachmentIds: ReadonlyArray<string>,
  ): Promise<{ images: AgentImage[]; others: MessageAttachment[] }> {
    return this.attachments.stagedAttachments(attachmentIds);
  }

  sweepAttachments(): Promise<void> {
    return this.attachments.sweepAttachments();
  }

  close(): Promise<void> {
    return this.runs.close();
  }
}
