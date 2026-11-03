import { randomUUID } from "node:crypto";

import type { Database } from "@chef/database";
import type { ConversationEvent, EffortLevel } from "@chef/domain";
import { Effect } from "effect";

import type { ResolvedAgentAccount } from "../agent-accounts";
import type { AgentRequest, runEngineTurn } from "../agents";
import type { ApprovalScope } from "../approval-rules";
import { ConversationError } from "../conversations";
import { attempt, runPromise } from "../errors";
import type { ApprovalPolicy } from "./ApprovalBroker";
import { makeEventProjector, type Coalescing, type EventBody } from "./EventProjector";
import type { LiveRun } from "./RunService";

export interface ChildLaunch {
  executable: string;
  environment: ResolvedAgentAccount["environment"];
  model: string | null;
  effort: EffortLevel | null;
  fastMode: boolean;
  launchArguments: readonly string[];
  autoCompactWindow: number | null;
  cwd: string;
  directories: string[];
  protectedDirectories: readonly string[];
  approvalScope: ApprovalScope;
  context: string;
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

export const delegationTaskLimit = 8000;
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
  publish(event: ConversationEvent, conversationId: string): void;
  reportError(cause: unknown): void;
}

export class DelegationService {
  constructor(private readonly host: DelegationHost) {}

  elegationResultLimit = 8000;

  delegation(parent: LiveRun, launch: ChildLaunch): NonNullable<AgentRequest["delegate"]> {
    return {
      description: `Delegate a self-contained task to a child run that Chef supervises; the user approves each delegation. The child works in the same workspaces with the same approvals. tools defaults to read-only (${readOnlyTools.join(", ")}) and may only list ${[...delegableTools].join(", ")}. At most ${maxActiveChildren} children run at once, and children cannot delegate. Returns the child's final answer.`,
      run: (task, tools, signal) =>
        this.delegate(parent, launch, task, tools ?? readOnlyTools, signal),
    };
  }

  private async delegate(
    parent: LiveRun,
    launch: ChildLaunch,
    task: string,
    tools: readonly string[],
    signal: AbortSignal | undefined,
  ): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string) => ({ text, isError: true });

    if (parent.ended || parent.controller.signal.aborted)
      return refuse("The delegating run has stopped.");

    if (!task.trim() || task.length > delegationTaskLimit)
      return refuse(`Describe the delegated task in 1 to ${delegationTaskLimit} characters.`);

    const refusedTools = tools.filter((name) => !delegableTools.has(name));

    if (refusedTools.length || new Set(tools).size !== tools.length)
      return refuse(
        `Delegated runs may only use ${[...delegableTools].join(", ")}, each once. Refused: ${refusedTools.join(", ") || "duplicate tools"}.`,
      );

    if ([...parent.children.values()].filter((item) => !item.ended).length >= maxActiveChildren)
      return refuse(
        `At most ${maxActiveChildren} delegated runs can be active at once. Wait for one to finish, then delegate again.`,
      );

    const finished = Promise.withResolvers<void>();
    const child: LiveRun = {
      id: randomUUID(),
      thread: parent.thread,
      controller: new AbortController(),
      approvals: new Map(),
      finished: finished.promise,
      events: Promise.resolve(),
      parent,
      children: new Map(),
      ended: false,
      status: "running",
      conversationId: parent.conversationId,
    };

    parent.children.set(child.id, child);
    const stop = () => child.controller.abort(new ConversationError("The delegating run stopped."));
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
            child.thread.id,
            parent.id,
            child.id,
            task,
            tools,
          );

          recorded = true;

          for (const event of events) this.host.publish(event, child.conversationId);
        });

        await this.host.runTurn(
          {
            harnessId: parent.thread.harnessId!,
            executable: launch.executable,
            environment: launch.environment,
            model: launch.model,
            effort: launch.effort,
            fastMode: launch.fastMode,
            // SAFETY: a child delegated while its parent plans stays read-only, like its parent.
            planMode: parent.thread.planMode,
            launchArguments: launch.launchArguments,
            autoCompactWindow: launch.autoCompactWindow,
            cwd: launch.cwd,
            directories: launch.directories,
            protectedDirectories: launch.protectedDirectories,
            resume: null,
            signal: child.controller.signal,
            tools,
            prompt: `${launch.context}\nYou are a child run delegated by Chef. Complete only this task and reply with your result.\n\nDelegated task:\n${task}`,
          },
          projector.run,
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
