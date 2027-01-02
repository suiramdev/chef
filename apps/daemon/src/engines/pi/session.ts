import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";

import { showUiToolName, type AgentTask } from "@chef/domain";
import {
  Cause,
  Data,
  Deferred,
  Duration,
  Effect,
  Match,
  Option,
  Queue,
  Schema,
  type Scope,
  Stream,
} from "effect";
import { log } from "evlog";

import type { AgentApprovalDecision, AgentApprovalRequest } from "../../agents/request";
import { attempt, runPromise } from "../../shared/errors";
import {
  EngineProtocolError,
  EngineTurnFailed,
  EngineUnavailable,
  type EngineError,
  type EngineEvent,
  type EngineSession,
  type OpenSessionInput,
  type ResumeToken,
  type TurnEffortControl,
  type TurnInput,
} from "../engine";
import { EngineOptionUnsupported } from "../options";
import { agentTools, ruleProposalTool, ruleTool } from "./agent-tools";
import {
  chefExtension,
  effortTool,
  messageTool,
  messageToolName,
  messagingGuidance,
  messagingGuidanceInMessage,
  messagingReminder,
  silentTurnRefusal,
  silentTurnReminder,
  steeringGuidance,
  questionTool,
  referenceTool,
  resultInstruction,
  resultTool,
  resultToolName,
  showTool,
  tasksTool,
  type ChefBridge,
  verdict,
} from "./chef-tools";
import {
  compactionOverrides,
  compactionWindow,
  defaultPiCompaction,
  exceedsBackgroundThreshold,
  isVirtualModel,
} from "./compaction";
import { credentialGuidance, credentialTools } from "./credential-tools";
import { deferTools, loadToolsName } from "./deferred-tools";
import { confirmNo, confirmYes, type PiDialogHandler } from "./extension-ui";
import { interfaceStream } from "./interface-stream";
import { messageStream } from "./message-stream";
import {
  beginPiTurn,
  endPiTurn,
  idlePiState,
  interruptPiTurn,
  mapPiRecord,
  PiRecord,
  PiSessionStats,
  piContextUsage,
  piUsage,
  PiTurnOutcome,
} from "./messages";
import {
  agentMessageTool,
  collaboratorTool,
  missionMessageTool,
  missionTool,
  ownerTools,
} from "./mission-tools";
import type { PiAgentSession, PiImage, PiModel } from "./sdk";
import { piToolNames, findModel, thinkingLevel } from "./session-models";
import { subagentStream } from "./subagent-stream";
import { subagentTool } from "./subagent-tool";
import { endsTurn } from "./tool-reply";

type Envelope = Data.TaggedEnum<{
  Event: { readonly event: EngineEvent };
  End: {};
  Failure: { readonly error: EngineError };
}>;

const Envelope = Data.taggedEnum<Envelope>();

export interface PiRunOptions {
  readonly model?: string | null;
  readonly effort?: string | null;
}

export interface PiSession extends EngineSession {
  readonly steer: (message: TurnInput) => Effect.Effect<void, EngineError>;
  readonly followUp: (message: TurnInput) => Effect.Effect<void, EngineError>;
  readonly setOptions: (options: PiRunOptions) => Effect.Effect<void, EngineError>;
  readonly turnEffort: TurnEffortControl;
}

const providersDroppingPromptSections: ReadonlySet<string> = new Set(["antigravity-bridge"]);

// SAFETY: Stop stays bounded; an abort that hasn't settled by then still ends the turn, and closing the session disposes Pi, which kills its tool processes.
const abortGrace = Duration.seconds(3);

// SAFETY: closing a stdio MCP server escalates to SIGKILL of its process group within Pi's own timeouts; this only bounds a server that never answers.
const shutdownGrace = Duration.seconds(10);

// SAFETY: Pi answers a submit_result that breaks the schema with a tool error and lets the model try again, without limit; a model that keeps failing would otherwise send requests forever.
const resultAttempts = 3;

const decodeRecord = Schema.decodeUnknownOption(PiRecord);
const decodeStats = Schema.decodeUnknownOption(PiSessionStats);

const piImages = (input: TurnInput): PiImage[] | undefined =>
  input.images?.map((image) => ({ type: "image", data: image.base64, mimeType: image.mediaType }));

const failure = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)));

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

export class PiResultMissing extends Data.TaggedError("PiResultMissing")<{
  readonly message: string;
}> {}

const withdrawn = (signal: AbortSignal) =>
  Effect.callback<AgentApprovalDecision>((resume) => {
    const abort = () => resume(Effect.succeed(closedApproval));

    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });

    return Effect.sync(() => signal.removeEventListener("abort", abort));
  });

const modelName = (session: PiAgentSession) =>
  session.model ? `${session.model.provider}/${session.model.id}` : "pi";

interface Turn {
  readonly started: number;
  interrupted: boolean;
  reason: unknown;
  finishing: boolean;
  readonly silent: () => boolean;
  spoken: boolean;
}

export const openPiSession = (
  input: OpenSessionInput,
): Effect.Effect<PiSession, EngineError, Scope.Scope> =>
  Effect.gen(function* () {
    const pi = input.pi;

    // SAFETY: Chef's approvals, questions, agent tools and structured result reach Pi through its inline extension and custom tools; protected paths gate reads there.
    const scope = yield* Effect.scope;
    // SAFETY: each turn reads its own queue; a finished turn hands the next one a fresh queue, so its end never reaches the next turn and what arrives between turns (notices) does.
    let queue = yield* Queue.unbounded<Envelope>();
    let reading = queue;
    const tools = input.tools === undefined ? undefined : yield* piToolNames(input.tools);
    const model = input.options.model ? yield* findModel(pi, input.options.model) : undefined;
    const keepsCache = (candidate: PiModel) =>
      attempt(() => pi.keepsCacheOnMidTurnEffort(candidate)).pipe(
        Effect.orElseSucceed(() => false),
      );

    const effortControl =
      input.effortControl && model && (yield* keepsCache(model)) ? input.effortControl : undefined;

    const level = input.options.effort ? yield* thinkingLevel(input.options.effort) : undefined;
    const approvals = new Map<string, Deferred.Deferred<AgentApprovalDecision, unknown>>();
    let requests = 0;
    let closed = false;
    let turn: Turn | undefined;
    let started = false;
    let failed = false;
    const betweenTurns = () => started && !turn;
    let submitted: Option.Option<Schema.Json> = Option.none();
    let rejected = 0;
    let openQuestions = 0;
    const hasOpenQuestion = () => openQuestions > 0;
    const messaging = input.messaging === true && input.tools === undefined && !input.schema;

    const streamedInterfaces = interfaceStream({
      toolName: showUiToolName,
      limit: input.interfaces?.limit ?? 0,
      emit: (event) => Queue.offerUnsafe(queue, Envelope.Event({ event })),
      refusal: () => (turn?.silent() ? silentTurnRefusal : undefined),
    });

    const ask = (request: AgentApprovalRequest) => {
      const requestId = String(++requests);
      const question = request.questions !== undefined || request.credentials !== undefined;

      return Effect.gen(function* () {
        if (question) openQuestions += 1;
        // SAFETY: between turns no run is there to answer; a request then (an extension's late dialog) is refused like one on a closed session.
        if (closed || betweenTurns()) return closedApproval;
        const decision = yield* Deferred.make<AgentApprovalDecision, unknown>();
        approvals.set(requestId, decision);
        yield* Queue.offer(
          queue,
          Envelope.Event({ event: { type: "approval.requested", requestId, request } }),
        );

        return yield* Deferred.await(decision).pipe(Effect.raceFirst(withdrawn(request.signal)));
      }).pipe(
        Effect.catch(() => Effect.succeed(unanswered)),
        Effect.ensuring(
          Effect.sync(() => {
            approvals.delete(requestId);

            if (question) openQuestions -= 1;
          }),
        ),
      );
    };

    const streamedMessages = messageStream({
      emit: (event) => Queue.offerUnsafe(queue, Envelope.Event({ event })),
      allowed: () =>
        turn !== undefined &&
        turn.spoken &&
        !turn.finishing &&
        !turn.interrupted &&
        !turn.silent() &&
        !hasOpenQuestion(),
    });

    const gateSentMessage = (
      text: string,
      callId: string,
      workDone?: boolean,
    ): string | undefined => {
      if (closed || !turn || turn.finishing || turn.interrupted)
        return "This turn has ended, so the message was not delivered.";

      if (turn.silent()) return silentTurnRefusal;

      if (hasOpenQuestion() && !streamedMessages.has(callId))
        return "This turn is waiting on the user's answer, so this message was not delivered. Wait for their answer, then say this afterwards.";

      Queue.offerUnsafe(
        queue,
        Envelope.Event({
          event: { type: "message.sent", text, workDone, callId },
        }),
      );

      return undefined;
    };

    const updateTasks = (tasks: ReadonlyArray<AgentTask>): string | undefined => {
      if (closed || !turn || turn.finishing || turn.interrupted)
        return "This turn has ended, so the task list was not updated.";

      Queue.offerUnsafe(queue, Envelope.Event({ event: { type: "tasks.updated", tasks } }));

      return undefined;
    };

    let promptSections = { talking_to_the_user: "", chef_context: "" };

    const composedPrompt = (
      { prompt, standingContext = "", silent }: TurnInput,
      provider?: string,
    ) => {
      const forwardsSections = !providersDroppingPromptSections.has(provider ?? "");

      promptSections = {
        talking_to_the_user: messaging && forwardsSections ? messagingGuidance : "",
        chef_context: forwardsSections ? standingContext : "",
      };

      const reminder = silent?.()
        ? silentTurnReminder
        : forwardsSections
          ? messagingReminder
          : messagingGuidanceInMessage;

      return [forwardsSections ? "" : standingContext, prompt, messaging ? reminder : ""]
        .filter(Boolean)
        .join("\n\n");
    };

    const bridge: ChefBridge = {
      cwd: input.workspace.cwd,
      protectedDirectories: input.workspace.protectedDirectories ?? [],
      ask: (request) => runPromise(ask(request)),
      // SAFETY: a caller's own stop reason wins over the denial its abort produced.
      stop: (reason) => {
        const owner = turn;

        if (!owner || owner.finishing || owner.interrupted) return;
        owner.interrupted = true;
        owner.reason = reason;
      },
    };

    // SAFETY: extensions run in full conversation sessions only; a child restricted to named tools or a structured generation never executes user extension code.
    const extensions = input.tools === undefined && input.schema === undefined;

    const streamedSubagents =
      input.subagents && extensions ? subagentStream(input.subagents) : undefined;

    // SAFETY: an extension's dialogs become Chef questions, which always wait for the user even in auto approval mode; a confirm is a Yes/No question for that reason, and a free-text prompt is a question without options. A denial or a closed session answers the way Pi's headless modes do: cancelled.
    const dialog: PiDialogHandler = async (request) => {
      const { detail, options } = Match.value(request).pipe(
        Match.discriminatorsExhaustive("kind")({
          select: (select) => ({
            detail: undefined,
            options: select.options.map((label) => ({ label, description: "" })),
          }),
          confirm: (confirm) => ({
            detail: confirm.message,
            options: [
              { label: confirmYes, description: "" },
              { label: confirmNo, description: "" },
            ],
          }),
          input: (field) => ({ detail: field.placeholder, options: [] }),
          editor: (field) => ({ detail: field.prefill, options: [] }),
        }),
      );

      const question =
        request.kind === "confirm" && detail ? `${request.title}\n\n${detail}` : request.title;

      const decision = await bridge.ask({
        toolName: "Extension",
        input: JSON.stringify({ kind: request.kind, title: request.title, detail }),
        questions: [{ question, options, multiSelect: false }],
        signal: request.signal ?? new AbortController().signal,
      });

      return decision.decision === "deny" ? undefined : (decision.answers?.[question] ?? "");
    };

    const isRestrictedRun = input.tools !== undefined;
    const credentials = extensions ? input.credentials : undefined;
    const managementTools = [
      ...(input.agentManager && extensions ? agentTools(input.agentManager) : []),
      ...(input.missions && extensions
        ? [missionTool(input.missions), ...ownerTools(input.missions)]
        : []),
    ];

    const defersTools = model !== undefined && pi.keepsCacheOnToolAdditions(model);

    const loadTools = (names: readonly string[]) =>
      session.setActiveToolsByName([...session.getActiveToolNames(), ...names]);

    const customTools = [
      ...(isRestrictedRun ? [] : [questionTool(bridge)]),
      ...(credentials
        ? credentialTools(credentials, {
            ask: bridge.ask,
            interrupted: (decision, abort) => {
              verdict(bridge, decision, abort);
            },
          })
        : []),
      ...(messaging ? [messageTool({ send: gateSentMessage })] : []),
      ...(input.interfaces
        ? [referenceTool(input.interfaces), showTool(input.interfaces, streamedInterfaces)]
        : []),
      ...(effortControl ? [effortTool(effortControl)] : []),
      ...(extensions ? [tasksTool(updateTasks)] : []),
      ...(defersTools ? deferTools(managementTools, loadTools) : managementTools),
      ...(input.rules && extensions ? [ruleTool(input.rules)] : []),
      ...(input.ruleProposals && extensions ? [ruleProposalTool(input.ruleProposals)] : []),
      ...(input.messages && extensions
        ? [agentMessageTool(input.messages), missionMessageTool(input.messages)]
        : []),
      ...(input.collaborators && extensions ? [collaboratorTool(input.collaborators)] : []),
      ...(input.subagents && extensions ? [subagentTool(input.subagents)] : []),
      ...(input.schema
        ? [
            resultTool(input.schema, (value) => {
              const reply = input.onResult?.(value);

              if (reply === undefined) submitted = Option.some(value);
              else if (reply.status === "next") rejected = 0;

              return reply;
            }),
          ]
        : []),
    ];

    const { session, bound, contextCurrent } = yield* Effect.acquireRelease(
      attempt(() =>
        pi.createSession({
          cwd: input.workspace.cwd,
          untrusted: input.workspace.untrusted,
          resume: Option.getOrNull(Option.map(input.resume, (token) => token.value)),
          resumeAt: Option.getOrUndefined(input.resume)?.resumeAt,
          environment: input.environment,
          systemPrompt: input.systemPrompt,
          tools,
          model,
          thinkingLevel: level,
          extension: chefExtension(bridge, () => promptSections),
          customTools,
          appendSystemPrompt:
            [
              messaging ? steeringGuidance : undefined,
              credentials ? credentialGuidance : undefined,
              input.instructions,
              input.schema ? resultInstruction : undefined,
            ]
              .filter((part) => part !== undefined)
              .join("\n\n") || undefined,
          credentials: input.credentials,
          mcp: input.mcp,
          skills: input.skills,
          agentSkills: input.agentSkills,
          extensions,
          dialog,
          notify: (level, text) =>
            Queue.offerUnsafe(
              queue,
              Envelope.Event({ event: { type: "notice", level, text: text.slice(0, 2048) } }),
            ),
        }),
      ).pipe(
        Effect.mapError(
          (cause) =>
            new EngineUnavailable({
              message: `Pi couldn't start. ${failure(cause).message}`,
            }),
        ),
      ),
      ({ session: opened, bound: starting }) =>
        Effect.gen(function* () {
          // SAFETY: session_start (extensions, MCP connections) may still be running; shutting down before it ends would let it start MCP servers nothing closes.
          yield* attempt(() => starting).pipe(
            Effect.timeoutOrElse({ duration: shutdownGrace, orElse: () => Effect.void }),
            Effect.ignore,
          );

          if (!opened.isIdle)
            yield* attempt(() => opened.abort()).pipe(
              Effect.timeoutOrElse({ duration: abortGrace, orElse: () => Effect.void }),
              Effect.ignore,
            );

          // SAFETY: Pi closes MCP connections on session_shutdown, which dispose doesn't emit; then dispose aborts Pi's agent and running bash, whose whole process group is killed, so no tool or MCP server process outlives the session.
          yield* attempt(() =>
            opened.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }),
          ).pipe(
            Effect.timeoutOrElse({ duration: shutdownGrace, orElse: () => Effect.void }),
            Effect.ignore,
          );

          opened.dispose();
        }),
    );

    if (defersTools) loadTools([loadToolsName]);

    yield* Effect.addFinalizer(() =>
      Effect.gen(function* () {
        closed = true;

        for (const decision of approvals.values())
          yield* Deferred.succeed(decision, closedApproval);
      }),
    );

    // SAFETY: a structured run counts the submit_result calls Pi rejected this turn; reaching the cap ends Pi's run before it asks the model again, and the turn then fails for lack of a result.
    if (input.schema !== undefined) {
      const agent = session.agent;
      const finishTurn = agent.finishTurn;

      agent.finishTurn = (finished, signal) => {
        rejected += finished.toolResults.filter(
          (result) => result.toolName === resultToolName && result.isError,
        ).length;

        return rejected >= resultAttempts ? { action: "end" } : finishTurn?.(finished, signal);
      };
    }

    // SAFETY: a reply ends the run without another model call once a batch holds only delivered send_message calls and one is marked final, so a reply split over several messages ends as a single message does. So does a batch that handed this Mission to another agent, whose turn comes next. Any other tool result, a refused message, a user message queued meanwhile or an extension's turn_end continue still gets its model call. Pi's own turn-end hook always runs first.
    if (messaging) {
      const agent = session.agent;
      const finishTurn = agent.finishTurn;

      agent.finishTurn = async (finished, signal) => {
        const decision = await finishTurn?.(finished, signal);

        if (decision?.action === "continue") return decision;

        const finals = new Set(
          finished.message.content.flatMap((block) =>
            block.type === "toolCall" &&
            block.name === messageToolName &&
            block.arguments["final"] === true
              ? [block.id]
              : [],
          ),
        );

        const delivered = finished.toolResults.every((result) => !result.isError);
        const replied =
          finished.toolResults.every((result) => result.toolName === messageToolName) &&
          finished.toolResults.some((result) => finals.has(result.toolCallId));

        const ends =
          !agent.hasQueuedMessages() &&
          delivered &&
          (replied || finished.toolResults.some((result) => endsTurn(result.details)));

        return ends || decision?.action === "end" ? { action: "end" } : undefined;
      };
    }

    if (extensions)
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          pi.attachRun(session.sessionId, {
            notify: (text) =>
              Queue.offerUnsafe(
                queue,
                Envelope.Event({ event: { type: "notice", level: "info", text, source: "chef" } }),
              ),
            ask: async (question, options, signal) => {
              const decision = await bridge.ask({
                toolName: "Spending",
                input: JSON.stringify({ question }),
                questions: [
                  {
                    question,
                    options: options.map((label) => ({ label, description: "" })),
                    multiSelect: false,
                  },
                ],
                signal: signal ?? new AbortController().signal,
              });

              return decision.decision === "deny" ? undefined : decision.answers?.[question];
            },
          }),
        ),
        (detach) => Effect.sync(detach),
      );

    const resolved = session.model;
    // SAFETY: with no provider the SDK returns an "unknown/unknown" placeholder model, so the chosen model must be one Pi can actually reach.
    const reachable = resolved
      ? yield* attempt(() => pi.availableModel(resolved.provider, resolved.id)).pipe(
          Effect.orElseSucceed(() => undefined),
        )
      : undefined;

    if (!reachable)
      return yield* new EngineUnavailable({
        message:
          "Pi has no model provider configured. Configure one for Pi in Chef Settings, then try again.",
      });

    const resumeToken = Option.map(
      Option.fromNullishOr(session.sessionFile),
      (value): ResumeToken => ({ engine: "pi", value }),
    );

    const assumedWindow = yield* attempt(() => pi.modelsWithAssumedWindow()).pipe(
      Effect.orElseSucceed((): ReadonlySet<string> => new Set()),
    );

    let compaction = defaultPiCompaction;
    let compacting: Promise<boolean> = Promise.resolve(false);

    const applyCompaction = async () => {
      compaction = await pi.compaction();

      session.settingsManager.applyOverrides({
        compaction: {
          modelOverrides: compactionOverrides(session.modelRuntime.getModels(), compaction.window),
        },
      });
    };

    const effectiveWindow = () =>
      session.model && isVirtualModel(session.model) ? "model-max" : compaction.window;

    const contextWindow = (provider: string, id: string) => {
      const model = assumedWindow.has(`${provider}/${id}`)
        ? undefined
        : session.modelRuntime.getModel(provider, id);

      return model && compactionWindow(model.contextWindow, effectiveWindow());
    };

    const compactIdle = async (): Promise<boolean> => {
      await applyCompaction();

      const usage = session.getContextUsage();

      if (
        !compaction.background ||
        closed ||
        turn ||
        !session.isIdle ||
        !usage?.tokens ||
        !exceedsBackgroundThreshold(usage.tokens, usage.contextWindow, effectiveWindow())
      )
        return false;

      compacting = session.compact().then(
        () => true,
        (cause: unknown) => {
          if (!closed)
            log.warn({ action: "background_compaction_failed", error: failure(cause).message });

          return false;
        },
      );

      return compacting;
    };

    let state = idlePiState;
    let announced = false;

    const offer = (events: ReadonlyArray<EngineEvent>) =>
      Queue.offerAllUnsafe(
        queue,
        events.map((event) => Envelope.Event({ event })),
      );

    // SAFETY: `owner` pins a late finisher (a rejected prompt, the abort grace) to its own turn, so it never ends a newer one.
    const finish = (reported: PiTurnOutcome, owner: Turn) => {
      if (turn !== owner || owner.finishing) return;
      owner.finishing = true;
      state = endPiTurn(state);

      const outcome =
        input.schema !== undefined &&
        PiTurnOutcome.$is("Completed")(reported) &&
        Option.isNone(submitted)
          ? PiTurnOutcome.Failed({
              error: new PiResultMissing({
                message:
                  rejected >= resultAttempts
                    ? `The model's result didn't match the expected shape after ${resultAttempts} tries, so Pi returned no structured result.`
                    : `Pi finished without calling ${resultToolName}, so it returned no structured result.`,
              }),
            })
          : reported;

      // SAFETY: the entry the session ends this turn on; rewinding the thread to this run continues the session from there. Pi writes its file only once the session holds a message, so a leaf that never reached the file is no checkpoint.
      const leaf = session.sessionManager.getLeafId();
      const checkpoint: EngineEvent[] =
        Option.isSome(resumeToken) && leaf !== null && existsSync(resumeToken.value.value)
          ? [{ type: "session.checkpoint", sessionId: resumeToken.value.value, checkpoint: leaf }]
          : [];

      const usage = Option.map(decodeStats(session.getSessionStats()), (stats) =>
        piUsage(stats, {
          model: Option.getOrElse(state.model, () => modelName(session)),
          complete: PiTurnOutcome.$is("Completed")(outcome),
          durationMs: Date.now() - owner.started,
        }),
      );

      const ending = PiTurnOutcome.$match(outcome, {
        Completed: () => ({ status: "completed" as const, error: undefined }),
        Interrupted: () => ({
          status: "interrupted" as const,
          error: owner.interrupted ? owner.reason : new Error("Pi stopped the turn."),
        }),
        Failed: ({ error }) => ({ status: "failed" as const, error }),
      });

      offer([
        ...checkpoint,
        ...Option.toArray(usage),
        ending.status === "failed"
          ? {
              type: "turn.completed",
              structuredOutput: undefined,
              status: ending.status,
              error: ending.error.message,
            }
          : {
              type: "turn.completed",
              structuredOutput: Option.getOrUndefined(submitted),
              status: ending.status,
            },
      ]);

      turn = undefined;
      failed = ending.status === "failed";

      // SAFETY: consumers still read an unsuccessful turn from the stream failure.
      Queue.offerUnsafe(
        queue,
        ending.status === "completed"
          ? Envelope.End()
          : Envelope.Failure({ error: new EngineTurnFailed({ cause: ending.error }) }),
      );

      queue = Effect.runSync(Queue.unbounded<Envelope>());
    };

    const unsubscribe = session.subscribe((event) => {
      streamedInterfaces.observe(event);

      if (messaging) streamedMessages.observe(event);
      streamedSubagents?.(event);

      if (event.type === "compaction_start") input.onCompacting?.(true);
      else if (event.type === "compaction_end") input.onCompacting?.(false);

      const record = Option.getOrUndefined(decodeRecord(event));

      if (!record) return;

      const mapped = mapPiRecord(state, record);
      state = mapped.state;

      // SAFETY: what Pi still reports of a turn already ended (a stopped run settling) belongs to no turn; it must not reach the next one.
      if (betweenTurns()) return;

      const owner = turn;
      const measured = piContextUsage(record, contextWindow);

      offer(mapped.events);

      if (measured) offer([{ type: "context.measured", usage: measured.usage }]);

      if (owner && Option.isSome(mapped.outcome)) finish(mapped.outcome.value, owner);
    });

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        unsubscribe();
        input.onCompacting?.(false);
      }),
    );

    // SAFETY: the engine prompt is Chef's wrapped text; only the user's own text, when it starts with a /name one of the session's extensions registered, runs that command instead, as in Pi itself. Nothing else dispatches or expands: no skill or template expands from the user's text.
    const extensionCommand = (input: TurnInput): string | undefined => {
      const text = input.userPrompt?.trim();
      const name = extensions && text ? /^\/(\S+)/.exec(text)?.[1] : undefined;

      return name !== undefined && session.extensionRunner.getCommand(name) !== undefined
        ? text
        : undefined;
    };

    const prompt = (turnInput: TurnInput, owner: Turn) =>
      attempt(async () => {
        // SAFETY: session_start (extension startup, MCP connections) finishes before the first prompt, so extensions see the session they set up before any input or tool call.
        await bound;

        await applyCompaction();
        await compacting;

        // SAFETY: a kept session may still be settling its previous run or compacting after it; Pi refuses a prompt during compaction.
        await session.waitForIdle();

        // SAFETY: a turn stopped while session_start ran must not prompt the closing session, which would start a provider request after Stop.
        if (closed || turn !== owner || owner.interrupted) return;

        const command = extensionCommand(turnInput);
        const composed = composedPrompt(turnInput, session.model?.provider);

        return session.prompt(command ?? composed, {
          images: piImages(turnInput),
          expandPromptTemplates: command !== undefined,
          source: "rpc",
          preflightResult: (disposition) => {
            if (disposition === "handled") finish(PiTurnOutcome.Completed(), owner);
          },
        });
      }).pipe(
        // SAFETY: Pi emits agent_settled before prompt() resolves, so a run ends the turn from the event stream; a prompt queued during settling resolves early and its run settles later.
        Effect.catch((cause) =>
          Effect.sync(() => finish(PiTurnOutcome.Failed({ error: failure(cause) }), owner)),
        ),
      );

    const currentModelKeepsCache = Effect.suspend(() =>
      session.model ? keepsCache(session.model) : Effect.succeed(false),
    );

    const running = () => turn !== undefined && !turn.finishing && !turn.interrupted;

    const turnEffort: TurnEffortControl = {
      keepsPromptCache: currentModelKeepsCache,
      applyToRunningTurn: (effort) =>
        Effect.gen(function* () {
          const level = yield* thinkingLevel(effort);

          if (!running() || !(yield* currentModelKeepsCache) || !running()) return false;

          session.setThinkingLevel(level);

          return true;
        }),
    };

    const queueMessage = (deliver: "steer" | "followUp") => (message: TurnInput) =>
      Effect.suspend(() => {
        if (!turn || turn.finishing)
          return Effect.fail(new EngineProtocolError({ message: "Pi has no running turn." }));

        const command = extensionCommand(message);

        // SAFETY: Pi runs an extension command at once, even mid-turn; it never queues as a message.
        return attempt(async () => {
          if (command === undefined) {
            await session[deliver](message.prompt, piImages(message));

            if (turn) turn.spoken = message.spoken === true;
          } else
            await session.prompt(command, {
              expandPromptTemplates: true,
              streamingBehavior: deliver,
              source: "rpc",
            });
        }).pipe(
          Effect.mapError((cause) => new EngineProtocolError({ message: failure(cause).message })),
          Effect.asVoid,
        );
      });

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
              new EngineProtocolError({
                message: "Pi runs one turn at a time; steer it or queue a follow-up instead.",
              }),
            );

          if (closed)
            return Effect.fail(new EngineProtocolError({ message: "This Pi session has closed." }));

          const owner: Turn = {
            started: Date.now(),
            interrupted: false,
            reason: undefined,
            finishing: false,
            silent: turnInput.silent ?? (() => false),
            spoken: turnInput.spoken === true,
          };

          turn = owner;
          started = true;
          reading = queue;
          state = beginPiTurn(state);
          submitted = Option.none();
          rejected = 0;
          streamedInterfaces.reset();
          streamedMessages.reset();

          offer([
            { type: "turn.started" },
            { type: "generation.started", sessionId: session.sessionId },
            ...Option.match(resumeToken, {
              onNone: () => [],
              onSome: (token): EngineEvent[] =>
                announced ? [] : [{ type: "session.ready", resumeToken: token }],
            }),
          ]);

          announced = true;

          return Effect.asVoid(Effect.forkIn(prompt(turnInput, owner), scope));
        }),
      interrupt: (reason) =>
        Effect.suspend(() => {
          const owner = turn;

          if (!owner || owner.finishing) return Effect.void;

          owner.interrupted = true;
          owner.reason = reason ?? new Error("Pi stopped the turn.");
          state = interruptPiTurn(state);

          return Effect.asVoid(
            Effect.forkIn(
              attempt(() => session.abort()).pipe(
                Effect.timeoutOrElse({ duration: abortGrace, orElse: () => Effect.void }),
                Effect.ignore,
                Effect.andThen(Effect.sync(() => finish(PiTurnOutcome.Interrupted(), owner))),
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
      steer: queueMessage("steer"),
      followUp: queueMessage("followUp"),
      setOptions: (options) =>
        Effect.gen(function* () {
          if (options.model) {
            const selected = yield* findModel(pi, options.model);

            yield* attempt(() => session.setModel(selected)).pipe(
              Effect.mapError(
                (cause) =>
                  new EngineOptionUnsupported({ option: "model", message: failure(cause).message }),
              ),
            );
          }

          if (options.effort) session.setThinkingLevel(yield* thinkingLevel(options.effort));
        }),
      turnEffort,
      compactIdle: attempt(compactIdle),
      resumeToken: Effect.succeed(resumeToken),
      // SAFETY: a failed turn may have left Pi or its extensions in a state nothing tested, and a stop whose abort never settled still runs; both close instead of serving another turn.
      reusable: Effect.sync(() => !closed && !turn && !failed && !session.isStreaming),
      contextCurrent: Effect.try(contextCurrent).pipe(Effect.orElseSucceed(() => false)),
      transcriptBytes: Option.match(resumeToken, {
        onNone: () => Effect.succeed(0),
        onSome: ({ value }) =>
          attempt(() => stat(value)).pipe(
            Effect.map(({ size }) => size),
            Effect.orElseSucceed(() => 0),
          ),
      }),
    } satisfies PiSession;
  });
