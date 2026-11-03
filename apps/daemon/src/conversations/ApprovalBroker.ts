import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import type { Database } from "@chef/database";
import type { ApprovalQuestion, Thread } from "@chef/domain";
import { Effect } from "effect";

import type { AgentApprovalDecision, AgentRequest } from "../agents";
import {
  inside,
  rememberableApproval,
  type ApprovalScope,
  type RememberableApproval,
} from "../approval-rules";
import { ConversationError } from "../conversations";
import { EngineRegistry } from "../engines/EngineRegistry";
import { attempt, runPromise } from "../errors";
import type { EventBody } from "./EventProjector";

export interface PendingApproval {
  questions?: readonly ApprovalQuestion[];
  plan: boolean;
  remembered?: RememberableApproval;
  resolve(result: AgentApprovalDecision): void;
}

export interface ApprovalRun<Run> {
  readonly id: string;
  thread: Thread;
  readonly controller: AbortController;
  readonly approvals: Map<string, PendingApproval>;
  readonly parent?: Run;
  readonly children: ReadonlyMap<string, Run>;
  ended: boolean;
}

export interface ApprovalPolicy {
  readonly scope: ApprovalScope;
  readonly protectedDirectories: readonly string[];
}

export interface ApprovalHost<Run> {
  readonly database: Pick<Database, "approvalRules" | "addApprovalRule" | "setThreadPlanMode">;
  run(conversationId: string): Run | undefined;
  emit(run: Run, events: readonly EventBody[]): Promise<void>;
  snapshotChanged(): Promise<void>;
}

export class ApprovalBroker<Run extends ApprovalRun<Run>> {
  constructor(private readonly host: ApprovalHost<Run>) {}

  permission(
    run: Run,
    { scope, protectedDirectories }: ApprovalPolicy,
  ): AgentRequest["onApproval"] {
    return async ({ toolName, input, signal, callId, questions, plan, action }) => {
      const target = action?.kind === "file-edit" ? resolve(scope.cwd, action.path) : null;
      const guarded =
        target !== null &&
        protectedDirectories.some((directory) => inside(resolve(directory), target));

      const remembered = action && !guarded ? await rememberableApproval(scope, action) : null;
      const allowed =
        remembered !== null &&
        (await this.host.database.approvalRules(remembered.repositoryId)).some(
          remembered.allowedBy,
        );

      if (run.controller.signal.aborted || signal.aborted)
        return { decision: "deny", message: "This run has stopped.", interrupt: true };

      // SAFETY: auto mode approves actions, never the user's own decisions: questions and plans always ask.
      // SAFETY: a path inside a protected checkout always asks, even in auto mode or under a remembered rule.
      if (
        !guarded &&
        !questions &&
        plan === undefined &&
        (run.parent ?? run).thread.approvalMode === "auto"
      )
        return { decision: "allow" };

      if (allowed) return { decision: "allow" };

      const approvalId = `${run.id}:${randomUUID()}`;
      const pending = Promise.withResolvers<AgentApprovalDecision>();

      const approval: PendingApproval = {
        questions,
        plan: plan !== undefined,
        remembered: remembered ?? undefined,
        resolve: pending.resolve,
      };

      run.approvals.set(approvalId, approval);
      const engine = run.thread.harnessId
        ? EngineRegistry.displayName(run.thread.harnessId)
        : "The agent";

      const abort = () =>
        pending.resolve({
          decision: "deny",
          message: "This request was interrupted.",
          interrupt: true,
        });

      let withdrawn = false;
      const withdraw = () => {
        withdrawn =
          run.approvals.get(approvalId) === approval &&
          !run.ended &&
          !run.controller.signal.aborted;

        abort();
      };

      signal.addEventListener("abort", withdraw, { once: true });
      run.controller.signal.addEventListener("abort", abort, { once: true });

      return runPromise(
        attempt(async () => {
          await this.host.emit(run, [
            {
              type: "approval-requested",
              approvalId,
              toolName,
              callId: callId && callId.length <= 256 ? callId : undefined,
              input,
              questions,
              plan,
              alwaysAllow: remembered ? { label: remembered.label } : undefined,
            },
            {
              type: "run-status",
              status: "awaiting-approval",
              message:
                plan === undefined
                  ? `${engine} needs your decision before continuing.`
                  : `${engine} finished planning. Review the plan before it continues.`,
            },
          ]);

          const decision = await pending.promise;

          if (withdrawn && run.approvals.delete(approvalId) && !run.controller.signal.aborted)
            await this.host.emit(run, [
              { type: "approval-resolved", approvalId, decision: "withdrawn" },
              {
                type: "run-status",
                status: run.approvals.size ? "awaiting-approval" : "running",
                message: null,
              },
            ]);

          return decision;
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              signal.removeEventListener("abort", withdraw);
              run.controller.signal.removeEventListener("abort", abort);
              run.approvals.delete(approvalId);
            }),
          ),
        ),
      );
    };
  }

  async respond(
    conversationId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
  ): Promise<void> {
    const root = this.host.run(conversationId);
    const run =
      root &&
      [root, ...root.children.values()].find((item) => approvalId.startsWith(`${item.id}:`));

    const approval = run?.approvals.get(approvalId);

    if (!run || run.ended || run.controller.signal.aborted || !approval)
      throw new ConversationError(
        "This approval belongs to a stopped or completed run and can no longer be answered.",
      );

    if (
      decision === "allow" &&
      approval.questions?.some((question) => !answers?.[question.question]?.trim())
    )
      throw new ConversationError("Answer each question before continuing.");

    if (scope === "always" && decision !== "allow")
      throw new ConversationError("Only an allowed request can be remembered.");

    const remembered = scope === "always" ? approval.remembered : undefined;

    if (scope === "always" && !remembered)
      throw new ConversationError("Chef can't remember this request. Allow it once instead.");

    run.approvals.delete(approvalId);

    await runPromise(
      attempt(async () => {
        if (remembered)
          await this.host.database.addApprovalRule(remembered.repositoryId, remembered.rule);

        if (approval.plan && decision === "allow" && root) {
          await this.host.database.setThreadPlanMode(root.thread.id, false);
          root.thread = { ...root.thread, planMode: false };
          await this.host.snapshotChanged();
        }

        await this.host.emit(run, [
          { type: "approval-resolved", approvalId, decision },
          {
            type: "run-status",
            status: run.approvals.size ? "awaiting-approval" : "running",
            message: null,
          },
        ]);

        approval.resolve(
          decision === "allow"
            ? { decision: "allow", answers }
            : {
                decision: "deny",
                message: approval.plan
                  ? "The user wants to keep planning. Stop and wait for their feedback before revising the plan."
                  : "The user denied this request.",
              },
        );
      }).pipe(
        Effect.tapError((cause) =>
          Effect.sync(() => {
            approval.resolve({
              decision: "deny",
              message: "Chef could not save this approval.",
              interrupt: true,
            });

            run.controller.abort(cause);
          }),
        ),
      ),
    );

    if (!remembered || !root) return;

    for (const item of [root, ...root.children.values()])
      for (const [id, pending] of item.approvals)
        if (
          !item.ended &&
          !item.controller.signal.aborted &&
          pending.remembered?.repositoryId === remembered.repositoryId &&
          pending.remembered.allowedBy(remembered.rule)
        )
          await this.respond(conversationId, id, "allow");
  }
}
