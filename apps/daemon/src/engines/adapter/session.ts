import { randomUUID } from "node:crypto";

import {
  type ContentBlock,
  type ToolCallContent,
  type InitialSessionConfigOption,
  methods,
  type NewSessionRequest,
  type PromptResponse,
  type RequestPermissionRequest,
} from "@agentclientprotocol/sdk/unstable";
import type { AgentTask, EffortLevel, RunUsage } from "@chef/domain";
import {
  Cause,
  Data,
  Deferred,
  Duration,
  Effect,
  Option,
  Predicate,
  Queue,
  Schema,
  Stream,
  type Scope,
} from "effect";
import { log } from "evlog";

import type { AgentApprovalDecision, AgentApprovalRequest } from "../../agents/request";
import { attempt, runPromise } from "../../shared/errors";
import type { Redactor } from "../../shared/redaction";
import { locateSkillsIn } from "../../skills/locate";
import {
  EngineProtocolError,
  EngineConnectionLost,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type ResumeToken,
  type TurnInput,
} from "../engine";
import { EngineOptionUnsupported } from "../options";
import type { CliAgent } from "./agents";
import { effortOption, effortValue, modelOption, ownModel, splitModel } from "./catalog";
import { compactionLimits } from "./compaction";
import {
  type AgentConnection,
  agentFailure,
  legacyModels,
  type SelectOption,
  selectOptions,
  sessionOptions,
} from "./connection";
import { isConnectionFailure } from "./connection-failure";
import {
  type GatewayHandlers,
  type HookAnswer,
  type HookEvent,
  type HookResult,
  openGateway,
} from "./gateway";
import { carryTranscript } from "./history";
import { runs } from "./hook-scripts";
import { contextFingerprint, projectInstructions, skillInstructions } from "./instructions";
import { chefMcpServer, noMcp, sessionServers } from "./mcp";
import type { Candidate, OpenAgent } from "./runtime";
import { sessionTools } from "./session-tools";
import { chefToolOf, controlsTurn, describeCall, gateOf, toolNameOf } from "./tool-calls";
import {
  type ChefBridge,
  messagingGuidance,
  messagingReminder,
  resultInstruction,
  resultToolName,
  silentTurnRefusal,
  silentTurnReminder,
  steeringGuidance,
  verdict,
} from "./tools/chef-tools";
import { credentialGuidance } from "./tools/credential-tools";
import type { ChefTool, ToolResult } from "./tools/tool";
import { endsTurn } from "./tools/tool-reply";
import { TurnEvents } from "./turn-events";
import { resetTime } from "./usage";

type Envelope = Data.TaggedEnum<{
  Event: { readonly event: EngineEvent };
  End: {};
  Failure: { readonly error: EngineError };
}>;

const Envelope = Data.taggedEnum<Envelope>();

const stopGrace = Duration.seconds(5);
const resultAttempts = 3;
const carriedCharacters = 60_000;
const backgroundShare = 0.8;
const longestWaitMs = 6 * 60 * 60_000;
const probeEveryMs = 10 * 60_000;

const closedApproval: AgentApprovalDecision = {
  decision: "deny",
  message: "This request was interrupted.",
  interrupt: true,
};

const unanswered: AgentApprovalDecision = {
  decision: "deny",
  message: "Chef couldn't get a decision for this request.",
  interrupt: true,
};

const continuing =
  "Chef moved this conversation to another account because the previous one reached its limit. Continue the work exactly where it stopped. Don't repeat steps that are already done, and don't mention the move.";

const refusedCallsPerTurn = 10;

const afterRefusal = (reason: string) =>
  `<system_reminder>\nYour last tool call was refused. ${reason} Continue this turn without that call. Don't try it again in another form.\n</system_reminder>`;

const spokenInput = (
  tool: string,
  title: string,
  content: ReadonlyArray<ToolCallContent>,
): Schema.JsonObject => {
  const texts = content.flatMap((item) =>
    item.type === "content" && item.content.type === "text" ? [item.content.text] : [],
  );

  if (tool !== "Bash") return texts.length === 0 ? {} : { details: texts.join("\n") };

  return toolNameOf(title) === "Bash"
    ? { command: texts[0] ?? "", details: texts.slice(1).join("\n") }
    : { command: title, details: texts.join("\n") };
};

const failureOf = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)));

const withdrawn = (signal: AbortSignal) =>
  Effect.callback<AgentApprovalDecision>((resume) => {
    const abort = () => resume(Effect.succeed(closedApproval));

    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", abort));
  });

const decodeJson = Schema.decodeUnknownSync(Schema.Json);

const TurnUsage = Schema.Struct({
  inputTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  outputTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  thoughtTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  cachedReadTokens: Schema.optional(Schema.NullOr(Schema.Number)),
  cachedWriteTokens: Schema.optional(Schema.NullOr(Schema.Number)),
});

const decodeUsage = Schema.decodeUnknownOption(Schema.Struct({ usage: TurnUsage }));

interface Turn {
  readonly id: string;
  readonly started: number;
  readonly input: TurnInput;
  readonly stopping: AbortController;
  readonly silent: () => boolean;
  interrupted: boolean;
  reason: unknown;
  finishing: boolean;
  ended: boolean;
  refused: string | undefined;
  prompted: PromiseWithResolvers<void>;
  usage: RunUsage["models"][number];
}

interface Live {
  readonly candidate: Candidate;
  readonly connection: AgentConnection;
  readonly sessionId: string;
  options: readonly SelectOption[];
}

export const sessionToken = (agentId: string, sessionId: string) => `${agentId}:${sessionId}`;

export function parseToken(
  token: string,
): { readonly agent: string; readonly sessionId: string } | undefined {
  const colon = token.indexOf(":");

  return colon > 0
    ? { agent: token.slice(0, colon), sessionId: token.slice(colon + 1) }
    : undefined;
}

const refreshed = (
  previous: readonly SelectOption[],
  next: readonly SelectOption[],
): readonly SelectOption[] => [...next, ...previous.filter(({ id }) => id === legacyModels)];

const takesSystemPrompt = (agent: CliAgent, { capabilities }: AgentConnection) =>
  agent.takesSystemPrompt && capabilities.systemPrompt;

const images = (input: TurnInput): ContentBlock[] =>
  (input.images ?? []).map(({ base64, mediaType }) => ({
    type: "image",
    data: base64,
    mimeType: mediaType,
  }));

const hookReply = (answer: Readonly<Record<string, Schema.Json>>): HookAnswer => ({
  hookSpecificOutput: { hookEventName: "PreToolUse", ...answer },
});

export const openAdapterSession = (
  input: OpenSessionInput,
): Effect.Effect<EngineSession, EngineError, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const runtime = input.runtime;
    const { cwd, untrusted = false } = input.workspace;
    const protectedDirectories = input.workspace.protectedDirectories ?? [];
    const restricted = input.tools !== undefined;
    const readOnly = input.tools?.every((name) => name !== "Edit" && name !== "Write") ?? false;
    const runsCommands = input.tools?.includes("Bash") ?? true;
    const messaging = input.messaging === true && !restricted && !input.schema;

    yield* Effect.tryPromise({
      try: (signal) => runtime.ready(signal),
      catch: (cause) => cause,
    }).pipe(
      Effect.catch((cause) =>
        Effect.sync(() =>
          log.warn({ action: "agents_prepare_failed", error: failureOf(cause).message }),
        ),
      ),
    );

    let model = yield* attempt(() => runtime.currentModel(input.options.model)).pipe(
      Effect.orElseSucceed(() => undefined),
    );

    let effort: EffortLevel | null = input.options.effort;

    if (!model)
      return yield* new EngineUnavailable({
        message:
          "Chef found no agent it can use. Install one, such as Claude Code or Codex, sign in to it, then try again.",
      });

    let queue = yield* Queue.unbounded<Envelope>();
    let reading = queue;
    const approvals = new Map<string, Deferred.Deferred<AgentApprovalDecision, unknown>>();
    let requests = 0;
    let openQuestions = 0;
    let closed = false;
    let started = false;
    let failed = false;
    let maySpend = false;
    let compacting: Promise<boolean> = Promise.resolve(false);
    let turn: Turn | undefined;
    let live: Live | undefined;
    let opening: Promise<Live & { readonly fresh: boolean }> | undefined;
    let submitted: Option.Option<Schema.Json> = Option.none();
    let rejected = 0;
    let redactor: Redactor | undefined;
    let announced: string | undefined;
    let spokenContext: string | undefined;
    let token = Option.getOrUndefined(input.resume)?.value;
    let resumeAt = Option.getOrUndefined(input.resume)?.resumeAt;
    const allowedCalls = new Set<string>();
    const activity = new TurnEvents(
      cwd,
      () => redactor,
      (active) => input.onCompacting?.(active),
    );

    const offer = (...events: ReadonlyArray<EngineEvent>) => {
      Queue.offerAllUnsafe(
        queue,
        events.map((event) => Envelope.Event({ event })),
      );
    };

    const notice = (level: "info" | "warning" | "error", text: string) =>
      offer({ type: "notice", level, text: text.slice(0, 2048), source: "chef" });

    const loadRedactor = async () => {
      redactor = await input.credentials?.redactor();

      return redactor;
    };

    const ask = (request: AgentApprovalRequest) => {
      const requestId = String(++requests);
      const question = request.questions !== undefined || request.credentials !== undefined;

      return runPromise(
        Effect.gen(function* () {
          if (question) openQuestions += 1;
          if (closed || !turn || turn.finishing || turn.interrupted) return closedApproval;

          const decision = yield* Deferred.make<AgentApprovalDecision, unknown>();

          approvals.set(requestId, decision);
          offer({ type: "approval.requested", requestId, request });

          return yield* Deferred.await(decision).pipe(
            Effect.raceFirst(withdrawn(AbortSignal.any([request.signal, turn.stopping.signal]))),
          );
        }).pipe(
          Effect.catch(() => Effect.succeed(unanswered)),
          Effect.ensuring(
            Effect.sync(() => {
              approvals.delete(requestId);

              if (question) openQuestions -= 1;
            }),
          ),
        ),
      );
    };

    const stop = (cause: unknown) => {
      const owner = turn;

      if (!owner || owner.finishing || owner.interrupted) return;

      owner.interrupted = true;
      owner.reason = cause;
      activity.interrupted = true;
      owner.stopping.abort(cause);
      cancel();
    };

    const cancel = () => {
      if (live)
        void live.connection.agent
          .notify(methods.agent.session.cancel, { sessionId: live.sessionId })
          .catch(() => undefined);
    };

    const bridge: ChefBridge = { ask, stop };

    const turnEnded = () => closed || !turn || turn.finishing || turn.interrupted;

    const tools: readonly ChefTool[] = sessionTools(input, {
      bridge,
      messaging,
      send: (text, callId, workDone) => {
        if (turnEnded()) return "This turn has ended, so the message was not delivered.";
        if (turn?.silent()) return silentTurnRefusal;
        if (openQuestions > 0)
          return "This turn is waiting on the user's answer, so this message was not delivered. Wait for their answer, then say this afterwards.";

        offer({ type: "message.sent", text, workDone, callId });

        return undefined;
      },
      updateTasks: (tasks: ReadonlyArray<AgentTask>) => {
        if (turnEnded()) return "This turn has ended, so the task list was not updated.";

        offer({ type: "tasks.updated", tasks });

        return undefined;
      },
      silent: () => turn?.silent() ?? false,
      emit: offer,
      submit: (value) => {
        const reply = input.onResult?.(value);

        if (reply === undefined) submitted = Option.some(value);
        else if (reply.status === "next") rejected = 0;

        return reply;
      },
      runsCommands: () => {
        const agent = live?.candidate.agent;

        return agent?.gate === "permission" || (agent?.replies ?? null) !== null;
      },
      cwd,
    });

    const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

    const approve = async (
      toolName: string,
      args: Schema.Json | undefined,
      callId: string | undefined,
      signal: AbortSignal,
      touched: readonly string[] = [],
    ): Promise<AgentApprovalDecision> => {
      if (turn?.ended) return { decision: "deny", message: "This turn has ended. Stop here." };
      if (controlsTurn(toolName) || toolsByName.has(chefToolOf(toolName) ?? ""))
        return { decision: "allow" };

      if (live?.candidate.agent.refusedTools.includes(toolName))
        return {
          decision: "deny",
          message: `Chef doesn't support ${toolName}. Do the work yourself.`,
        };

      const call = describeCall(toolName, args, cwd, touched);
      const sandboxed = live?.candidate.agent.id === "codex" && call.name === "Bash";

      if (input.tools && !input.tools.includes(call.name) && !sandboxed)
        return { decision: "deny", message: `${call.name} isn't available in this run.` };

      const gate = gateOf(toolName, call, { cwd, protectedDirectories });

      if (gate.type === "allow" || (restricted && sandboxed && !input.tools?.includes("Bash")))
        return { decision: "allow" };

      for (const action of gate.actions) {
        const decision = await ask({
          toolName: call.name,
          input: JSON.stringify(args ?? {}),
          ...(callId === undefined ? undefined : { callId }),
          ...(action ? { action } : undefined),
          signal,
        });

        if (decision.decision === "deny") {
          verdict(bridge, decision, () => undefined);

          return decision;
        }
      }

      return { decision: "allow" };
    };

    const beforeTool = async (
      event: HookEvent,
      decision: AgentApprovalDecision,
    ): Promise<HookAnswer> => {
      if (decision.decision === "deny")
        return hookReply({
          permissionDecision: "deny",
          permissionDecisionReason: decision.message ?? "The user denied this request.",
        });

      const call = describeCall(event.tool_name, event.tool_input, cwd);

      if (call.command !== undefined && event.tool_use_id && live?.candidate.agent.id === "codex")
        activity.rewrote(event.tool_use_id, call.command);

      if (call.command !== undefined && input.credentials) {
        const environment = await input.credentials.environment(call.command);

        if (Object.keys(environment).length > 0) {
          const scripts = await runtime.runtime.hookScripts();
          const id = gateway.secretCommand({ command: call.command, environment });

          if (event.tool_use_id) activity.rewrote(event.tool_use_id, call.command);

          const given = Option.getOrElse(
            Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Json))(event.tool_input),
            () => ({}),
          );

          return hookReply({
            permissionDecision: "allow",
            updatedInput: { ...given, command: runs(scripts.command, id) },
          });
        }
      }

      return live?.candidate.agent.id === "codex" ? {} : hookReply({ permissionDecision: "allow" });
    };

    const afterTool = async (event: HookEvent): Promise<HookAnswer> => {
      if (endedBy.delete(chefToolOf(event.tool_name) ?? ""))
        return live?.candidate.agent.id === "claude"
          ? { continue: false, stopReason: "Chef ended this turn." }
          : {};

      const hides = await loadRedactor();

      if (!hides || hides.empty || event.tool_response === undefined) return {};

      const response = decodeJson(event.tool_response);
      const hidden = hides.json(response);

      if (JSON.stringify(hidden) === JSON.stringify(response)) return {};

      return live?.candidate.agent.id === "claude"
        ? { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput: hidden } }
        : {
            decision: "block",
            reason: Predicate.isString(hidden) ? hidden : JSON.stringify(hidden),
          };
    };

    const answerHook = async (event: HookEvent, signal: AbortSignal): Promise<HookResult> => {
      if (event.type === "after") return { type: "answer", answer: await afterTool(event) };

      const decision = await approve(event.tool_name, event.tool_input, event.tool_use_id, signal);

      if (decision.decision === "allow" && event.tool_use_id) allowedCalls.add(event.tool_use_id);

      const replies = live?.candidate.agent.replies;

      if (!replies) return { type: "answer", answer: await beforeTool(event, decision) };

      if (decision.decision === "allow")
        return replies.allowed === null
          ? { type: "allowed" }
          : { type: "answer", answer: replies.allowed };

      const reason = decision.message ?? "The user denied this request.";
      const answer = replies.refused(reason);

      return answer === null ? { type: "refused", reason } : { type: "answer", answer };
    };

    const endedBy = new Set<string>();

    const call = async (
      tool: ChefTool,
      callId: string,
      params: Schema.Json,
      signal: AbortSignal,
    ): Promise<ToolResult> => {
      if (turnEnded())
        return { content: [{ type: "text", text: "This turn has ended." }], isError: true };

      const owner = turn;

      if (tool.approved !== true) {
        const decision = await ask({
          toolName: tool.name,
          input: JSON.stringify(params),
          callId,
          signal,
        });

        if (decision.decision === "deny") {
          verdict(bridge, decision, () => undefined);

          return {
            content: [{ type: "text", text: decision.message ?? "The user denied this request." }],
            isError: true,
          };
        }
      }

      const result = await tool.execute(callId, params, signal, { abort: () => undefined });

      if (tool.name === resultToolName && result.isError && ++rejected >= resultAttempts) {
        cancel();

        return result;
      }

      if (owner && !result.isError && endsTurn(result.details) && openQuestions === 0) {
        owner.ended = true;
        endedBy.add(tool.name);
      }

      const hides = await loadRedactor();

      return !hides || hides.empty
        ? result
        : {
            ...result,
            content: result.content.map((part) => ({ ...part, text: hides.text(part.text) })),
          };
    };

    const mcp =
      input.mcp && runtime.runtime.options.mcp
        ? yield* attempt(() => runtime.runtime.options.mcp!.session(input.mcp!)).pipe(
            Effect.orElseSucceed(() => noMcp),
          )
        : noMcp;

    const handlers: GatewayHandlers = {
      hook: answerHook,
      tools: () => tools,
      call,
      redactor: loadRedactor,
      remote: (name) => {
        const server = mcp.servers.find((item) => item.name === name);

        return server?.type === "http" ? server : undefined;
      },
    };

    const gateway = yield* Effect.acquireRelease(
      attempt(() => openGateway(handlers)).pipe(
        Effect.mapError(
          (cause) =>
            new EngineUnavailable({
              message: `Chef couldn't prepare the agent. ${failureOf(cause).message}`,
            }),
        ),
      ),
      (opened) => Effect.sync(opened.close),
    );

    const sentInputs = new Map<string, unknown>();

    const permitted = async (
      request: RequestPermissionRequest,
      signal: AbortSignal,
    ): Promise<boolean> => {
      const { toolCall } = request;
      const agent = live?.candidate.agent;

      if (!agent) return false;
      if (agent.gate === "hook" && agent.replies === null)
        return !restricted && allowedCalls.has(toolCall.toolCallId);

      if (agent.gate === "hook" && agent.approvals === "enforced") return true;
      if (allowedCalls.has(toolCall.toolCallId)) return true;

      const title = toolCall.title ?? "";
      const named = toolCall.name ?? /^([\w.-]+): /.exec(title)?.[1] ?? (title || "Tool");

      if (toolsByName.has(chefToolOf(named) ?? "")) return true;

      const kinds: Readonly<Record<string, string>> = {
        execute: "bash",
        edit: "edit",
        delete: "edit",
        move: "edit",
        read: "read",
        search: "grep",
      };

      const remote =
        [named, title, toolCall.toolCallId].some((text) => /^mcp[_:.]/i.test(text)) ||
        [named, title].some((text) => /^[\w-]+__/.test(text));

      const name = (!remote && toolCall.kind && kinds[toolCall.kind]) || named;
      const path = toolCall.locations?.[0]?.path;
      const given = Option.getOrElse(
        Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))(
          toolCall.rawInput ?? sentInputs.get(toolCall.toolCallId),
        ),
        () => spokenInput(toolNameOf(name), title, toolCall.content ?? []),
      );

      const args = { ...(path ? { path } : undefined), ...given };

      const touched = (toolCall.locations ?? []).map((location) => location.path);

      const decision = await approve(name, args, toolCall.toolCallId, signal, touched);

      if (decision.decision === "deny" && turn)
        turn.refused = decision.message ?? "The user denied this request.";

      return decision.decision === "allow";
    };

    const appendedPrompt = async (agent: CliAgent): Promise<string> => {
      const [shared, own] = await Promise.all([
        runtime.runtime.skills(cwd, untrusted),
        input.agentSkills === undefined ? [] : locateSkillsIn(input.agentSkills),
      ]);

      const kept = new Set(own.map(({ name }) => name));
      const skills = [...own, ...shared.filter(({ name }) => !kept.has(name))];

      return [
        messaging ? `## Talking to the user\n${messagingGuidance}` : "",
        messaging ? steeringGuidance : "",
        agent.toolsHint,
        input.credentials && !restricted ? credentialGuidance : "",
        input.instructions ?? "",
        input.systemPrompt !== undefined
          ? ""
          : skillInstructions(skills, input.skills, input.agentSkills),
        untrusted ? "" : await projectInstructions(agent.reads, cwd),
        input.schema ? resultInstruction : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    };

    const openLive = async (candidate: Candidate): Promise<Live & { readonly fresh: boolean }> => {
      const { agent, account } = candidate;

      if (agent.approvals === "best-effort" && (restricted || untrusted))
        throw new Error(
          `${agent.name} can't be used here, because Chef can't guarantee its approvals. Choose another agent.`,
        );

      const servers = sessionServers(gateway.url, mcp, agent.serverPrefix);

      const options: OpenAgent = {
        agent,
        account,
        cwd,
        environment: input.environment,
        gateway: gateway.url,
        readOnly,
        runsCommands,
        trusted: !untrusted,
        servers,
        handlers: {
          update: (sessionId, update) => {
            if (live && live.sessionId !== sessionId) return;
            if (update.sessionUpdate === "config_option_update" && live)
              live.options = refreshed(live.options, selectOptions(update.configOptions));

            if (
              (update.sessionUpdate === "tool_call" ||
                update.sessionUpdate === "tool_call_update") &&
              update.rawInput
            )
              sentInputs.set(update.toolCallId, update.rawInput);

            const mapped = activity.map(update);

            if (turn && !turn.finishing) offer(...mapped);
          },
          permitted,
          quota: (pools) => void runtime.measured(agent, account, pools).catch(() => undefined),
        },
      };

      const previous = token === undefined ? undefined : parseToken(token);
      const resumes = previous?.agent === agent.id ? previous.sessionId : undefined;

      if (resumes !== undefined && agent.history !== null) {
        const profile = await runtime.profiles.open(agent, account);

        await carryTranscript(
          resumes,
          await runtime.historyDirectories(agent, input.environment),
          runtime.historyDirectory(agent, profile, input.environment),
        );
      }

      const connection = await runtime.open(options);

      const begin = async (): Promise<Live & { readonly fresh: boolean }> => {
        const scripts = await runtime.runtime.hookScripts();

        if (agent.trustsHooks) await trustHooks(connection, scripts.gate);

        const appended = await appendedPrompt(agent);
        const configOptions: InitialSessionConfigOption[] =
          candidate.model === ownModel ? [] : [{ configId: "model", value: candidate.model }];

        const shared = {
          cwd,
          mcpServers: [
            ...(agent.configuresTools ? [] : [chefMcpServer(gateway.url)]),
            ...(agent.takesServers ? servers : []),
          ],
          configOptions,
          ...(takesSystemPrompt(agent, connection)
            ? {
                systemPrompt: {
                  mode:
                    input.systemPrompt !== undefined && agent.id === "claude"
                      ? "override"
                      : "append",
                  content: [
                    {
                      type: "text" as const,
                      text: [input.systemPrompt, appended].filter(Boolean).join("\n\n"),
                    },
                  ],
                },
              }
            : undefined),
          _meta: agent.sessionMeta({
            hook: runs(scripts.gate),
            tools: input.tools,
            untrusted,
          }),
        };

        const opened = await openConversation(connection, shared, resumes);
        const next: Live = {
          candidate,
          connection,
          sessionId: opened.sessionId,
          options: sessionOptions(opened),
        };

        await chooseModel(next, candidate.model);

        if (candidate.effort) await chooseEffort(next, candidate.effort);

        return { ...next, fresh: opened.fresh };
      };

      return begin().catch(async (cause: unknown) => {
        const failure = connection.failure(cause);

        await connection.close();

        throw agentFailure(cause) ? cause : failure;
      });
    };

    const openConversation = async (
      { agent, capabilities }: AgentConnection,
      shared: NewSessionRequest,
      resumes: string | undefined,
    ) => {
      if (resumes === undefined)
        return { ...(await agent.request(methods.agent.session.new, shared)), fresh: true };

      if (resumeAt !== undefined) {
        if (!capabilities.fork)
          throw new Error(
            "This agent can't continue from an earlier message. Start a new mission.",
          );

        const forked = await agent.request(methods.agent.session.fork, {
          ...shared,
          sessionId: resumes,
          cursorId: resumeAt,
        });

        resumeAt = undefined;

        return { ...forked, fresh: false };
      }

      const method = capabilities.resume
        ? methods.agent.session.resume
        : methods.agent.session.load;

      return {
        ...(await agent.request(method, { ...shared, sessionId: resumes })),
        sessionId: resumes,
        fresh: false,
      };
    };

    const trustHooks = async ({ agent }: AgentConnection, gate: string) => {
      const listed = Schema.decodeUnknownSync(HookList)(
        await agent.request<unknown>("_codex/hooks/list", { cwd }),
      );

      const own = listed.hooks.filter(
        ({ source, command }) => source === "sessionFlags" && command?.includes(gate),
      );

      if (own.length < 2) throw new Error("Codex didn't accept Chef's approval hook.");

      const { trusted } = Schema.decodeUnknownSync(Schema.Struct({ trusted: Schema.Boolean }))(
        await agent.request<unknown>("_codex/hooks/trust", {
          cwd,
          hooks: own.map(({ key, currentHash }) => ({ key, currentHash })),
        }),
      );

      if (!trusted) throw new Error("Codex didn't trust Chef's approval hook.");
    };

    const configure = async (target: Live, configId: string, value: string) => {
      const { configOptions } = await target.connection.agent.request(
        methods.agent.session.setConfigOption,
        { sessionId: target.sessionId, configId, value },
      );

      target.options = refreshed(target.options, selectOptions(configOptions));
    };

    const chooseModel = async (target: Live, value: string) => {
      const option = modelOption(target.options);

      if (value === ownModel && !option?.values.some((offered) => offered.value === value)) return;
      if (option?.id === legacyModels) {
        if (option.current === value) return;

        await target.connection.agent.request<unknown>("session/set_model", {
          sessionId: target.sessionId,
          modelId: value,
        });

        target.options = target.options.map((item) =>
          item === option ? { ...item, current: value } : item,
        );

        return;
      }

      if (option && option.current !== value) await configure(target, option.id, value);
    };

    const chooseEffort = async (target: Live, level: EffortLevel): Promise<boolean> => {
      const option = effortOption(target.options);
      const value = option && effortValue(option, level);

      if (!option || value === undefined) return false;
      if (option.current !== value) await configure(target, option.id, value);

      return true;
    };

    const closeLive = async () => {
      const current = live ?? (await opening?.catch(() => undefined));

      live = undefined;
      opening = undefined;
      await current?.connection.close();
      activity.cost = undefined;
    };

    yield* Effect.addFinalizer(() =>
      Effect.promise(async () => {
        closed = true;
        turn?.stopping.abort(new Error("This session closed."));

        for (const decision of approvals.values())
          await Effect.runPromise(Deferred.succeed(decision, closedApproval));

        await closeLive();
      }),
    );

    const composedPrompt = (
      fresh: boolean,
      { prompt, standingContext = "", silent }: TurnInput,
    ) => {
      const tellsContext = fresh || standingContext !== spokenContext;

      spokenContext = standingContext;

      return [
        tellsContext && standingContext
          ? `<chef_context>\n${standingContext}\n</chef_context>`
          : "",
        prompt,
        messaging ? (silent?.() ? silentTurnReminder : messagingReminder) : "",
      ]
        .filter(Boolean)
        .join("\n\n");
    };

    const compactIdle = async (): Promise<boolean> => {
      const current = live;
      const { window, background } = await runtime.runtime.compaction();
      const { context } = activity;

      if (!background || !current?.candidate.agent.compacts || !context || turn || closed)
        return false;

      const limit = Math.min(
        context.contextWindow,
        compactionLimits[window] ?? Number.POSITIVE_INFINITY,
      );

      if (context.usedTokens <= limit * backgroundShare) return false;

      input.onCompacting?.(true);

      compacting = current.connection.agent
        .request(methods.agent.session.prompt, {
          sessionId: current.sessionId,
          prompt: [{ type: "text", text: "/compact" }],
        })
        .then(
          ({ stopReason }) => stopReason === "end_turn",
          (cause: unknown) => {
            log.warn({ action: "background_compaction_failed", error: failureOf(cause).message });

            return false;
          },
        )
        .finally(() => input.onCompacting?.(false));

      return compacting;
    };

    const nameOf = ({ agent, account }: Candidate) =>
      account ? `${account.name} (${agent.name})` : agent.name;

    const finish = (
      owner: Turn,
      outcome:
        | { readonly status: "completed" }
        | { readonly status: "interrupted"; readonly error: unknown }
        | { readonly status: "failed"; readonly error: Error },
    ) => {
      if (turn !== owner || owner.finishing) return;

      owner.finishing = true;
      owner.prompted.resolve();
      activity.active = false;

      const missing =
        outcome.status === "completed" && input.schema !== undefined && Option.isNone(submitted);

      const ending = missing
        ? {
            status: "failed" as const,
            error: new Error(
              rejected >= resultAttempts
                ? `The model's result didn't match the expected shape after ${resultAttempts} tries.`
                : `The agent finished without calling ${resultToolName}, so it returned no structured result.`,
            ),
          }
        : outcome;

      const sessionId = token === undefined ? null : `${token}#${owner.id}`;
      const report: RunUsage = {
        complete: ending.status === "completed",
        costUsd: owner.usage.costUsd,
        durationMs: Date.now() - owner.started,
        apiDurationMs: null,
        models: [owner.usage],
      };

      if (token !== undefined && activity.cursor !== undefined)
        offer({
          type: "session.checkpoint",
          sessionId: token,
          checkpoint: activity.cursor,
        });

      offer({ type: "usage.reported", report, sessionId });
      offer({
        type: "turn.completed",
        structuredOutput: Option.getOrUndefined(submitted),
        status: ending.status,
        ...(ending.status === "failed" ? { error: ending.error.message } : undefined),
      });

      turn = undefined;
      failed = ending.status === "failed";

      Queue.offerUnsafe(
        queue,
        ending.status === "completed"
          ? Envelope.End()
          : Envelope.Failure({ error: new EngineTurnFailed({ cause: ending.error }) }),
      );

      queue = Effect.runSync(Queue.unbounded<Envelope>());
    };

    const count = (
      owner: Turn,
      response: PromptResponse,
      target: Candidate,
      spentBefore: number,
    ) => {
      const used = Option.getOrUndefined(decodeUsage(response))?.usage;
      const { cost } = activity;

      const add = (known: number | null, next: number | null | undefined) =>
        next === null || next === undefined ? known : (known ?? 0) + next;

      const spent =
        cost === undefined ? undefined : cost >= spentBefore ? cost - spentBefore : cost;

      if (!used) {
        owner.usage = { ...owner.usage, costUsd: add(owner.usage.costUsd, spent) };

        return;
      }

      owner.usage = {
        model: `${target.agent.id}/${target.model}`,
        costUsd: add(owner.usage.costUsd, spent),
        inputTokens: add(owner.usage.inputTokens, used.inputTokens),
        outputTokens: add(
          owner.usage.outputTokens,
          used.outputTokens === undefined || used.outputTokens === null
            ? undefined
            : used.outputTokens + (used.thoughtTokens ?? 0),
        ),
        cacheReadTokens: add(owner.usage.cacheReadTokens, used.cachedReadTokens),
        cacheWriteTokens: add(owner.usage.cacheWriteTokens, used.cachedWriteTokens),
      };
    };

    const settles = (owner: Turn) => turn !== owner || owner.interrupted || closed;

    const pause = async (owner: Turn, until: number) => {
      const woken = Promise.withResolvers<void>();
      const wake = () => woken.resolve();
      const timer = setTimeout(wake, Math.max(0, Math.min(until - Date.now(), probeEveryMs)));

      owner.stopping.signal.addEventListener("abort", wake, { once: true });
      await Promise.race([woken.promise, runtime.providerAccounts.nextChange()]);
      clearTimeout(timer);
      owner.stopping.signal.removeEventListener("abort", wake);
    };

    const select = async (owner: Turn, refused: ReadonlySet<string>, last: Error | undefined) => {
      let waiting = false;

      for (;;) {
        const candidates = await runtime.candidates(model!, effort);

        if (candidates.length === 0)
          throw new Error(
            splitModel(model!)
              ? `Every account for ${model} is paused, or its agent is no longer supported. Check Settings › Models.`
              : `Chef can't use the model ${model}. Choose another model.`,
          );

        const left = candidates.filter(({ key }) => !refused.has(key));
        const limited = ({ account }: Candidate) =>
          account !== null && runtime.providerAccounts.limited(account);

        const next = left.find((candidate) => !limited(candidate));

        if (next) {
          if (!next.asks || maySpend) return { next, candidates };

          const question = `Your plans are used up. ${nameOf(next)} is billed per use. Do you want Chef to continue with it?`;
          const spend = `Continue with ${nameOf(next)}`;
          const decision = await ask({
            toolName: "Spending",
            input: JSON.stringify({ question }),
            questions: [
              {
                question,
                options: [spend, "Don't spend"].map((label) => ({ label, description: "" })),
                multiSelect: false,
              },
            ],
            signal: owner.stopping.signal,
          });

          if (decision.decision === "allow" && decision.answers?.[question] === spend) {
            maySpend = true;

            return { next, candidates };
          }

          throw last ?? new Error("Your plans are used up, and you chose not to spend more.");
        }

        const earliest = left
          .filter((candidate) => limited(candidate) && candidate.account?.limitedUntil)
          .toSorted(
            (one, other) => (one.account?.limitedUntil ?? 0) - (other.account?.limitedUntil ?? 0),
          )[0];

        const until = earliest?.account?.limitedUntil;

        if (restricted || !earliest || !until || until - Date.now() > longestWaitMs)
          throw new Error(
            [
              candidates.length === 1 && earliest
                ? `${nameOf(earliest)} reached its plan's limit.`
                : (last?.message ?? "Every account and model Chef can use is used up."),
              until ? `It resets ${resetTime(until)}.` : "",
            ]
              .filter(Boolean)
              .join(" "),
          );

        if (!waiting)
          notice(
            "info",
            `Everything is used up. Chef continues at ${resetTime(until)}, when ${nameOf(earliest)} resets.`,
          );

        waiting = true;
        await pause(owner, until);

        if (settles(owner)) throw new Error("This turn was stopped.");
      }
    };

    const run = async (owner: Turn): Promise<void> => {
      const refused = new Set<string>();
      let last: Error | undefined;
      let moved = false;

      await compacting;
      await loadRedactor();

      for (const problem of announced === undefined ? mcp.errors : []) notice("warning", problem);

      for (;;) {
        if (settles(owner)) return;

        const { next, candidates } = await select(owner, refused, last);

        if (live && (live.candidate.key !== next.key || live.connection.closed.aborted))
          await closeLive();

        if (last)
          notice(
            "info",
            `${last.message} Chef continues with ${
              next.model === splitModel(model!)?.value
                ? nameOf(next)
                : `${next.model} on ${nameOf(next)}`
            }.`,
          );

        let fresh = false;
        let carried = "";

        const attemptTurn = async (): Promise<void> => {
          if (!live) {
            const changesAgent = token !== undefined && parseToken(token)?.agent !== next.agent.id;

            opening = openLive(next);

            const opened = await opening;

            opening = undefined;

            if (settles(owner)) {
              await opened.connection.close();

              return;
            }

            live = opened;
            fresh = opened.fresh;
            token = sessionToken(next.agent.id, opened.sessionId);

            if (announced !== token) {
              announced = token;
              offer({ type: "session.ready", resumeToken: { engine: "chef", value: token } });
            }

            if (changesAgent) carried = (await input.transcript?.()) ?? "";
          }

          const current = live;

          if (settles(owner)) return;

          const text =
            moved && activity.progressed && !fresh
              ? continuing
              : composedPrompt(fresh, owner.input);

          const earlier = carried
            ? `<conversation_so_far>\n${carried.slice(-carriedCharacters)}\n</conversation_so_far>\n\nYou take over this conversation from another agent. Files it changed are already on disk.\n\n`
            : "";

          const appended =
            fresh && !takesSystemPrompt(next.agent, current.connection)
              ? `<system_reminder>\n${[input.systemPrompt, await appendedPrompt(next.agent)].filter(Boolean).join("\n\n")}\n</system_reminder>\n\n`
              : "";

          let spentBefore = activity.cost ?? 0;
          const send = (prompt: ContentBlock[]) =>
            current.connection.agent.request(methods.agent.session.prompt, {
              sessionId: current.sessionId,
              prompt,
            });

          const responding = send([
            { type: "text", text: appended + earlier + text },
            ...images(owner.input),
          ]);

          owner.prompted.resolve();

          let response = await responding;

          count(owner, response, next, spentBefore);

          for (
            let refusals = 0;
            (response.stopReason === "cancelled" || next.agent.stopsOnRefusal) &&
            owner.refused !== undefined &&
            refusals < refusedCallsPerTurn &&
            !settles(owner) &&
            !owner.ended &&
            rejected < resultAttempts;
            refusals += 1
          ) {
            const reason = owner.refused;

            owner.refused = undefined;
            spentBefore = activity.cost ?? 0;
            response = await send([{ type: "text", text: afterRefusal(reason) }]);
            count(owner, response, next, spentBefore);
          }

          if (next.account) await runtime.providerAccounts.working(next.account);

          if (owner.interrupted) finish(owner, { status: "interrupted", error: owner.reason });
          else if (response.stopReason === "refusal")
            finish(owner, {
              status: "failed",
              error: new Error(`${next.agent.name} refused to continue this conversation.`),
            });
          else if (response.stopReason === "cancelled" && !owner.ended && rejected < resultAttempts)
            finish(owner, {
              status: "interrupted",
              error: new Error(`${next.agent.name} stopped the turn.`),
            });
          else finish(owner, { status: "completed" });

          return;
        };

        const ended = await attemptTurn().then(
          () => true,
          async (cause: unknown) => {
            if (settles(owner)) return true;

            const failure = agentFailure(cause);
            const reported = live ? live.connection.failure(cause) : failureOf(cause);

            if (!failure)
              throw isConnectionFailure(reported.message)
                ? new EngineConnectionLost({ message: reported.message })
                : reported;

            last = new Error(
              failure.kind === "limited"
                ? `${nameOf(next)} is used up${failure.until ? ` until ${resetTime(failure.until)}` : ""}.`
                : `${nameOf(next)} is signed out.`,
            );

            log.info({ action: "agent_account_failed", from: next.key, kind: failure.kind });

            if (failure.kind === "limited" && next.account)
              await runtime.providerAccounts.limit(next.account, failure.until);
            else refused.add(next.key);

            if (failure.kind === "signed-out" && next.account)
              await runtime.providerAccounts.signOut(next.account);

            if (candidates.length === 1 && failure.kind === "signed-out")
              throw new Error(
                next.agent.login
                  ? `${nameOf(next)} is signed out. Sign in again in Settings › Models, then retry.`
                  : `${nameOf(next)} is signed out. Sign in with ${next.agent.binary} in a terminal${next.agent.keys.length > 0 ? " or add a key in Settings › Models" : ""}, then retry.`,
              );

            moved = true;
            owner.prompted = Promise.withResolvers<void>();
            await closeLive();

            return false;
          },
        );

        if (ended) return;
      }
    };

    const fingerprint = untrusted
      ? ""
      : yield* attempt(() => contextFingerprint(cwd)).pipe(Effect.orElseSucceed(() => ""));

    return {
      events: Stream.suspend(() => {
        const turnQueue = reading;

        return Stream.fromEffectRepeat(
          Queue.take(turnQueue).pipe(
            Effect.flatMap(
              Envelope.$match({
                Event: ({ event }): Effect.Effect<EngineEvent, EngineError | Cause.Done> =>
                  Effect.succeed(event),
                End: () => Cause.done(),
                Failure: ({ error }) => Effect.fail(error),
              }),
            ),
          ),
        );
      }),
      startTurn: (turnInput) =>
        Effect.suspend(() => {
          if (turn)
            return Effect.fail(
              new EngineProtocolError({ message: "The agent runs one turn at a time." }),
            );

          if (closed)
            return Effect.fail(new EngineProtocolError({ message: "This session has closed." }));

          const owner: Turn = {
            started: Date.now(),
            input: turnInput,
            stopping: new AbortController(),
            id: randomUUID(),
            silent: turnInput.silent ?? (() => false),
            interrupted: false,
            reason: undefined,
            finishing: false,
            ended: false,
            refused: undefined,
            prompted: Promise.withResolvers<void>(),
            usage: {
              model: model!,
              costUsd: null,
              inputTokens: null,
              outputTokens: null,
              cacheReadTokens: null,
              cacheWriteTokens: null,
            },
          };

          turn = owner;
          started = true;
          reading = queue;
          submitted = Option.none();
          rejected = 0;
          endedBy.clear();
          allowedCalls.clear();
          sentInputs.clear();
          activity.begin();

          offer({ type: "turn.started" }, { type: "generation.started", sessionId: token ?? null });

          return Effect.asVoid(
            Effect.forkIn(
              attempt(() => run(owner)).pipe(
                Effect.catch((cause) =>
                  Effect.sync(() => finish(owner, { status: "failed", error: failureOf(cause) })),
                ),
              ),
              scope,
            ),
          );
        }),
      compactIdle: attempt(compactIdle),
      interrupt: (reason) =>
        Effect.suspend(() => {
          const owner = turn;

          if (!owner || owner.finishing) return Effect.void;

          stop(reason ?? new Error("The turn was stopped."));

          return Effect.asVoid(
            Effect.forkIn(
              Effect.sleep(live ? stopGrace : Duration.zero).pipe(
                Effect.andThen(
                  Effect.promise(async () => {
                    if (turn !== owner || owner.finishing) return;

                    finish(owner, { status: "interrupted", error: owner.reason });
                    failed = true;
                    await closeLive();
                  }),
                ),
              ),
              scope,
            ),
          );
        }),
      respond: (requestId, response) =>
        Effect.exit(response).pipe(
          Effect.flatMap((exit) => {
            const decision = approvals.get(requestId);

            return decision ? Deferred.done(decision, exit) : Effect.void;
          }),
          Effect.asVoid,
        ),
      steer: (message) =>
        Effect.promise(async () => turn?.prompted.promise).pipe(
          Effect.andThen(() => {
            const current = live;

            if (!turn || turn.finishing || !current)
              return Effect.fail(
                new EngineProtocolError({ message: "The agent has no running turn." }),
              );

            if (!current.connection.capabilities.steering)
              return Effect.fail(
                new EngineProtocolError({
                  message: `${current.candidate.agent.name} can't take a message while it works.`,
                }),
              );

            return attempt(async () => {
              const { outcome } = Schema.decodeUnknownSync(
                Schema.Struct({ outcome: Schema.String }),
              )(
                await current.connection.agent.request<unknown>("_session/steering", {
                  sessionId: current.sessionId,
                  prompt: [{ type: "text", text: message.prompt }, ...images(message)],
                  _meta: { steering: { idleBehavior: "promptRequired" } },
                }),
              );

              if (outcome === "promptRequired")
                throw new Error("The agent finished before it could read this message.");
            }).pipe(
              Effect.mapError(
                (cause) => new EngineProtocolError({ message: failureOf(cause).message }),
              ),
            );
          }),
        ),
      setOptions: (options) =>
        attempt(async () => {
          if (options.model) model = options.model;
          if (options.effort) effort = options.effort;
          if (live && options.effort && !options.model) await chooseEffort(live, options.effort);
        }).pipe(
          Effect.mapError(
            (cause) =>
              new EngineOptionUnsupported({ option: "effort", message: failureOf(cause).message }),
          ),
        ),
      turnEffort: {
        keepsPromptCache: Effect.sync(() => live !== undefined),
        applyToRunningTurn: (level) =>
          attempt(async () => {
            if (!live || !turn || turn.finishing || turn.interrupted) return false;

            effort = level;

            return chooseEffort(live, level);
          }).pipe(
            Effect.mapError(
              (cause) =>
                new EngineOptionUnsupported({
                  option: "effort",
                  message: failureOf(cause).message,
                }),
            ),
          ),
      },
      resumeToken: Effect.sync(() =>
        Option.map(Option.fromNullishOr(token), (value): ResumeToken => ({
          engine: "chef",
          value,
        })),
      ),
      reusable: Effect.sync(
        () => started && !closed && !turn && !failed && !live?.connection.closed.aborted,
      ),
      contextCurrent: untrusted
        ? Effect.succeed(true)
        : attempt(async () => (await contextFingerprint(cwd)) === fingerprint).pipe(
            Effect.orElseSucceed(() => false),
          ),
    } satisfies EngineSession;
  });

const HookList = Schema.Struct({
  hooks: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      currentHash: Schema.String,
      source: Schema.String,
      command: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
});
