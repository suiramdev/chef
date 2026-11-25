import { randomUUID } from "node:crypto";

import type { Database } from "@chef/database";
import type { BotSkills, ThreadEvent, EffortLevel } from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agents/accounts";
import type { AgentRequest, AgentToolReply } from "../agents/request";
import type { runEngineTurn } from "../agents/run";
import type { McpScope } from "../engines/pi/mcp";
import { attempt, runPromise } from "../shared/errors";
import type { ApprovalPolicy } from "./approvals/approval-broker";
import type { ApprovalScope } from "./approvals/rules";
import { autoEffortTurn, watchTurn } from "./auto-effort-monitor";
import { resolveAutoEffort } from "./effort-resolver";
import { ThreadError } from "./errors";
import { makeEventProjector, type Coalescing, type EventBody } from "./event-projector";
import type { LiveRun } from "./live-run";

export interface ChildLaunch {
  environment: ResolvedAgentAccount["environment"];
  pi: ResolvedAgentAccount["pi"];
  model: string | null;
  effort: EffortLevel | null;
  cwd: string;
  protectedDirectories: readonly string[];
  approvalScope: ApprovalScope;
  context: string;
  mcp: McpScope;
  skills: BotSkills;
  auto?: {
    readonly levels: readonly EffortLevel[];
    readonly ceiling: EffortLevel;
    readonly current: () => EffortLevel | null;
  };
}

// SAFETY: keep a Set; object lookup would treat inherited keys like `constructor` as granted tools.
const delegableTools: ReadonlySet<string> = new Set([
  "Read",
  "Grep",
  "Glob",
  "Bash",
  "Edit",
  "Write",
]);

const readOnlyTools = ["Read", "Grep", "Glob"] as const;

export const maxActiveChildren = 2;

export const delegationMissionLimit = 8000;
export const delegationResultLimit = 8000;

export interface DelegationHost {
  readonly database: Pick<Database, "beginChildRun">;
  readonly coalescing?: Coalescing;
  readonly runTurn: typeof runEngineTurn;
  closing(): boolean;
  permission(run: LiveRun, policy: ApprovalPolicy): AgentRequest["onApproval"];
  emit(run: LiveRun, events: readonly EventBody[]): Promise<void>;
  serialize<T>(run: LiveRun, work: () => Promise<T>): Promise<T>;
  track(run: LiveRun, update: () => void): Promise<void>;
  publish(event: ThreadEvent, threadId: string): void;
  reportError(cause: unknown): void;
}

export class DelegationService {
  constructor(private readonly host: DelegationHost) {}

  elegationResultLimit = 8000;

  delegation(parent: LiveRun, launch: ChildLaunch): NonNullable<AgentRequest["delegate"]> {
    return {
      description: `Delegate a self-contained mission to a child run that Chef supervises; the user approves each delegation. The child works in the same workspaces with the same approvals. tools defaults to read-only (${readOnlyTools.join(", ")}) and may only list ${[...delegableTools].join(", ")}. At most ${maxActiveChildren} children run at once, and children cannot delegate. Returns the child's final answer.`,
      autoEffortLevels:
        launch.auto && launch.auto.levels.length > 1 ? launch.auto.levels : undefined,
      run: (mission, tools, signal, effort) =>
        this.delegate(parent, launch, mission, tools ?? readOnlyTools, signal, effort),
    };
  }

  private async delegate(
    parent: LiveRun,
    launch: ChildLaunch,
    mission: string,
    tools: readonly string[],
    signal: AbortSignal | undefined,
    requestedEffort: EffortLevel | undefined,
  ): Promise<AgentToolReply> {
    const refuse = (text: string) => ({ text, isError: true });
    const auto = launch.auto;

    if (requestedEffort !== undefined && !auto?.levels.includes(requestedEffort))
      return refuse(
        auto && auto.levels.length > 1
          ? `Pick the child's effort from: ${auto.levels.join(", ")}.`
          : "This delegation runs at your effort; leave effort out.",
      );

    const effort = requestedEffort ?? auto?.current() ?? launch.effort;

    if (parent.ended || parent.controller.signal.aborted)
      return refuse("The delegating run has stopped.");

    if (!mission.trim() || mission.length > delegationMissionLimit)
      return refuse(`Describe the delegated mission in 1 to ${delegationMissionLimit} characters.`);

    const refusedTools = tools.filter((name) => !delegableTools.has(name));

    if (refusedTools.length || new Set(tools).size !== tools.length)
      return refuse(
        `Delegated runs may only use ${[...delegableTools].join(", ")}, each once. Refused: ${refusedTools.join(", ") || "duplicate tools"}.`,
      );

    if (
      [...parent.children.values()].filter(
        (item) => !item.ended && (item.kind ?? "delegation") === "delegation",
      ).length >= maxActiveChildren
    )
      return refuse(
        `At most ${maxActiveChildren} delegated runs can be active at once. Wait for one to finish, then delegate again.`,
      );

    const finished = Promise.withResolvers<void>();
    const child: LiveRun = {
      id: randomUUID(),
      mission: parent.mission,
      controller: new AbortController(),
      approvals: new Map(),
      finished: finished.promise,
      events: Promise.resolve(),
      parent,
      children: new Map(),
      ended: false,
      status: "running",
      threadId: parent.threadId,
    };

    parent.children.set(child.id, child);
    const stop = () => child.controller.abort(new ThreadError("The delegating run stopped."));
    parent.controller.signal.addEventListener("abort", stop, { once: true });
    signal?.addEventListener("abort", stop, { once: true });
    const messageId = randomUUID();
    const approve = this.host.permission(child, {
      scope: launch.approvalScope,
      protectedDirectories: launch.protectedDirectories,
    });

    const projector = makeEventProjector({
      messageId,
      phase: "delegation",
      replyLimit: delegationResultLimit,
      emit: (events) => attempt(() => this.host.emit(child, events)),
      approve: (approval) => attempt(() => approve(approval)),
      coalescing: this.host.coalescing,
    });

    let recorded = false;

    return runPromise(
      attempt(async () => {
        await this.host.serialize(child, async () => {
          const events = await this.host.database.beginChildRun(
            child.mission.id,
            parent.id,
            child.id,
            mission,
            tools,
          );

          recorded = true;

          for (const event of events) this.host.publish(event, child.threadId);
        });

        if (auto && effort)
          await this.host.emit(child, [
            {
              type: "effort-changed",
              effort,
              previous: null,
              reason: requestedEffort ? "agent" : "initial",
            },
          ]);

        const autoTurn = auto
          ? autoEffortTurn({
              offersControl: auto.levels.length > 1,
              startsAt: effort,
              notStarted: "This run hasn't started yet.",
              resolve: (progress, judging) =>
                resolveAutoEffort({
                  pi: launch.pi,
                  model: launch.model,
                  prompt: mission,
                  ceiling: auto.ceiling,
                  signal: judging,
                  progress,
                }),
              emit: (events) => this.host.emit(child, events),
              signal: child.controller.signal,
            })
          : undefined;

        await this.host.runTurn(
          {
            harnessId: parent.mission.harnessId!,
            pi: launch.pi,
            environment: launch.environment,
            model: launch.model,
            effort,
            effortControl: autoTurn?.control,
            cwd: launch.cwd,
            protectedDirectories: launch.protectedDirectories,
            mcp: launch.mcp,
            skills: launch.skills,
            resume: null,
            signal: child.controller.signal,
            tools,
            prompt: `${launch.context}\nYou are a child run delegated by Chef. Complete only this mission and reply with your result.\n\nDelegated mission:\n${mission}`,
          },
          (session) =>
            autoTurn
              ? watchTurn(autoTurn.start(session), session, projector.run)
              : projector.run(session),
        );

        const reply = projector.reply();

        if (reply.started) await this.host.emit(child, [{ type: "message-end", messageId }]);
        await this.host.emit(child, [{ type: "run-status", status: "completed", message: null }]);

        return {
          text: reply.text || "The delegated run finished without a reply.",
          isError: false,
        };
      }).pipe(
        Effect.catch((cause) => {
          const message = (
            cause instanceof Error ? cause.message : "The delegated run stopped unexpectedly."
          ).slice(0, 4096);

          if (!recorded) return Effect.succeed(refuse(message));
          const status = child.controller.signal.aborted
            ? this.host.closing()
              ? "interrupted"
              : "cancelled"
            : "failed";

          return attempt(() =>
            this.host.emit(child, [
              ...(projector.reply().started ? [{ type: "message-end" as const, messageId }] : []),
              { type: "run-status", status, message },
            ]),
          ).pipe(Effect.ignore, Effect.as(refuse(`The delegated run ${status}: ${message}`)));
        }),
        Effect.ensuring(
          Effect.sync(() => {
            void this.host
              .track(child, () => {
                child.ended = true;
                parent.controller.signal.removeEventListener("abort", stop);
                signal?.removeEventListener("abort", stop);
                parent.children.delete(child.id);
                finished.resolve();
              })
              .catch((cause: unknown) => this.host.reportError(cause));
          }),
        ),
      ),
    );
  }
}
