import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

import type { Database } from "@chef/database";
import type { ApprovalMode, ApprovalQuestion, CredentialRequest, Mission } from "@chef/domain";
import { Effect } from "effect";

import type { CredentialAnswer } from "../../agents/credentials";
import type { AgentApprovalDecision, AgentRequest } from "../../agents/request";
import { EngineRegistry } from "../../engines/registry";
import { attempt, runPromise } from "../../shared/errors";
import { ThreadError } from "../errors";
import type { EventBody } from "../event-projector";
import { actionGuard } from "./command-guards";
import { rememberableApproval, type ApprovalScope, type RememberableApproval } from "./rules";

export interface ApprovalAsk {
  readonly toolName: string;
  readonly input: string;
  readonly questions?: readonly ApprovalQuestion[];
  readonly credentials?: CredentialRequest;
  readonly alwaysAllow?: { readonly label: string };
  readonly reason?: string;
}

export interface PendingApproval {
  questions?: readonly ApprovalQuestion[];
  remembered?: RememberableApproval;
  ask?: ApprovalAsk;
  requestedAt?: string;
  saving?: boolean;
  resolve(result: AgentApprovalDecision): void;
}

export interface ApprovalRun<Run> {
  readonly id: string;
  mission: Mission | null;
  readonly approvalMode: ApprovalMode;
  readonly controller: AbortController;
  readonly approvals: Map<string, PendingApproval>;
  readonly parent?: Run;
  readonly children: ReadonlyMap<string, Run>;
  ended: boolean;
  readonly agentName?: string;
}

export interface ApprovalPolicy {
  readonly scope: ApprovalScope;
  readonly protectedDirectories: readonly string[];
}

export interface ApprovalHost<Run> {
  readonly database: Pick<Database, "approvalRules" | "addApprovalRule">;
  run(threadId: string): Run | undefined;
  emit(run: Run, events: readonly EventBody[]): Promise<void>;
  mode(run: Run): Promise<ApprovalMode>;
  // SAFETY: the workspace lease; returns why the run may not run a command or edit a file now, or null when it may.
  lease(run: Run): string | null;
  saveCredentials(run: Run, request: CredentialRequest, answer: CredentialAnswer): Promise<void>;
  waiting?(run: Run, approvalId: string, ask: ApprovalAsk): void;
  readonly waitingAfter?: number;
}

export class ApprovalBroker<Run extends ApprovalRun<Run>> {
  constructor(private readonly host: ApprovalHost<Run>) {}

  permission(
    run: Run,
    { scope, protectedDirectories }: ApprovalPolicy,
  ): AgentRequest["onApproval"] {
    return async ({ toolName, input, signal, callId, questions, credentials, action }) => {
      const answered = questions !== undefined || credentials !== undefined;
      const mode = await this.host.mode(run);

      if (run.controller.signal.aborted || signal.aborted)
        return { decision: "deny", message: "This run has stopped.", interrupt: true };

      // SAFETY: the workspace lease comes before every shortcut, YOLO and auto mode included: a run that may not change the workspace now is refused at once, never asked.
      const refused = action ? this.host.lease(run) : null;

      if (refused !== null) return { decision: "deny", message: refused };

      // SAFETY: YOLO is the developer's explicit choice to skip every permission, guards included, like --dangerously-skip-permissions; questions are the developer's own decisions, so they still ask.
      if (mode === "yolo" && !answered) return { decision: "allow" };

      const guard = actionGuard(
        {
          cwd: scope.cwd,
          workspaces: scope.workspaces.map((workspace) => resolve(workspace.workspacePath)),
          protectedDirectories,
        },
        action,
      );

      const guarded = guard !== null;

      const remembered = action && !guarded ? await rememberableApproval(scope, action) : null;
      const allowed =
        remembered !== null &&
        (await this.host.database.approvalRules(remembered.repositoryId)).some(
          remembered.allowedBy,
        );

      if (run.controller.signal.aborted || signal.aborted)
        return { decision: "deny", message: "This run has stopped.", interrupt: true };

      // SAFETY: auto mode approves actions, never the user's own decisions: questions always ask.
      // SAFETY: a guarded action (protected checkout, sensitive file, critical removal, force push, sudo, downloaded script…) always asks, even in auto mode or under a remembered rule.
      if (!guarded && !answered && mode === "auto") return { decision: "allow" };

      if (allowed) return { decision: "allow" };

      const approvalId = `${run.id}:${randomUUID()}`;
      const pending = Promise.withResolvers<AgentApprovalDecision>();
      const ask: ApprovalAsk = {
        toolName,
        input,
        questions,
        credentials,
        alwaysAllow: remembered ? { label: remembered.label } : undefined,
        reason: guard ?? undefined,
      };

      const approval: PendingApproval = {
        questions,
        remembered: remembered ?? undefined,
        ask,
        requestedAt: new Date().toISOString(),
        resolve: pending.resolve,
      };

      run.approvals.set(approvalId, approval);
      const engine =
        run.agentName ??
        (run.mission?.harnessId ? EngineRegistry.displayName(run.mission.harnessId) : "The agent");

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

      const { waiting, waitingAfter } = this.host;
      const waited =
        waiting && waitingAfter !== undefined
          ? setTimeout(() => {
              if (run.approvals.get(approvalId) === approval && !run.ended)
                waiting.call(this.host, run, approvalId, ask);
            }, waitingAfter)
          : undefined;

      return runPromise(
        attempt(async () => {
          await this.host.emit(run, [
            {
              type: "approval-requested",
              approvalId,
              ...ask,
              callId: callId && callId.length <= 256 ? callId : undefined,
            },
            {
              type: "run-status",
              status: "awaiting-approval",
              message: `${engine} needs your decision before continuing.`,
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
              clearTimeout(waited);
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
    threadId: string,
    approvalId: string,
    decision: "allow" | "deny",
    answers?: Readonly<Record<string, string>>,
    scope: "once" | "always" = "once",
    credentials?: CredentialAnswer,
  ): Promise<void> {
    const root = this.host.run(threadId);
    const run =
      root &&
      [root, ...root.children.values()].find((item) => approvalId.startsWith(`${item.id}:`));

    const approval = run?.approvals.get(approvalId);

    if (!run || run.ended || run.controller.signal.aborted || !approval)
      throw new ThreadError(
        "This approval belongs to a stopped or completed run and can no longer be answered.",
      );

    if (
      decision === "allow" &&
      approval.questions?.some((question) => !answers?.[question.question]?.trim())
    )
      throw new ThreadError("Answer each question before continuing.");

    if (scope === "always" && decision !== "allow")
      throw new ThreadError("Only an allowed request can be remembered.");

    const remembered = scope === "always" ? approval.remembered : undefined;

    if (scope === "always" && !remembered)
      throw new ThreadError("Chef can't remember this request. Allow it once instead.");

    if (decision === "allow" && approval.ask?.credentials) {
      await this.saveCredentials(run, approval, approval.ask.credentials, credentials);

      if (run.approvals.get(approvalId) !== approval) return;
    }

    run.approvals.delete(approvalId);

    await runPromise(
      attempt(async () => {
        if (remembered)
          await this.host.database.addApprovalRule(remembered.repositoryId, remembered.rule);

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
            : { decision: "deny", message: "The user denied this request." },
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
          await this.respond(threadId, id, "allow");
  }

  private async saveCredentials(
    run: Run,
    approval: PendingApproval,
    request: CredentialRequest,
    answer: CredentialAnswer | undefined,
  ): Promise<void> {
    if (!answer) throw new ThreadError("Enter each credential, or deny this request.");
    if (approval.saving) throw new ThreadError("Chef is already saving these credentials.");

    approval.saving = true;

    await this.host.saveCredentials(run, request, answer).finally(() => {
      approval.saving = false;
    });
  }
}
