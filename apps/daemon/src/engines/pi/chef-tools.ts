import { homedir } from "node:os";
import { join, resolve } from "node:path";

import {
  AgentTasks,
  agentTaskLimit,
  agentTaskTitleLimit,
  type AgentTask,
  ApprovalQuestion,
  askMentionedAgentToolName,
  EffortDirection,
  effortNoteLimit,
  interfaceProgramLimit,
  interfaceTitleLimit,
  listCredentialsToolName,
  openuiReferenceToolName,
  requestCredentialToolName,
  showUiToolName,
  subagentToolName,
  updateTasksToolName,
  proposeRuleToolName,
} from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import type {
  AgentApprovalAction,
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentEffortControl,
  AgentInterfaces,
  AgentRequest,
  ResultReply,
} from "../../agents/request";
import { runPromise } from "../../shared/errors";
import { inside } from "../../threads/approvals/path-guards";
import { listAgentsToolName } from "./agent-tools";
import { loadToolsName } from "./deferred-tools";
import type { PiExtension, PiTool } from "./sdk";
import { text, toolReply } from "./tool-reply";

export interface ChefBridge {
  readonly cwd: string;
  readonly protectedDirectories: readonly string[];
  readonly ask: (request: AgentApprovalRequest) => Promise<AgentApprovalDecision>;
  readonly stop: (reason: Error) => void;
}

// SAFETY: keep a Map; object lookup would treat inherited keys like `constructor` as known tools.
export const chefTools: ReadonlyMap<string, readonly string[]> = new Map([
  ["Read", ["read"]],
  ["Grep", ["grep"]],
  ["Glob", ["find", "ls"]],
  ["Bash", ["bash"]],
  ["Edit", ["edit"]],
  ["Write", ["write"]],
]);

const chefNames: ReadonlyMap<string, string> = new Map([
  ...[...chefTools].flatMap(([chef, names]) => names.map((name) => [name, chef] as const)),
  ["antigravity_command", "Bash"],
  ["antigravity_edit", "Edit"],
  ["antigravity_read", "Read"],
  ["antigravity_search", "Grep"],
]);

const questionToolName = "ask_user_question";
const effortToolName = "set_effort";
export const resultToolName = "submit_result";
export const messageToolName = "send_message";

const sentMessageLimit = 32768;

const commandTools: ReadonlySet<string> = new Set(["bash", "powershell", "antigravity_command"]);
const editTools: ReadonlySet<string> = new Set(["edit", "write", "antigravity_edit"]);
const lookupTools: ReadonlySet<string> = new Set(["read", "ls", "antigravity_read"]);
const searchTools: ReadonlySet<string> = new Set(["grep", "find", "antigravity_search"]);

// SAFETY: showing an interface only adds to the thread, so, like the reference, it never waits on an approval. Starting sub-agents doesn't either: each sub-agent's own commands and edits ask under the chat's approval mode.
const answeredTools: ReadonlySet<string> = new Set([
  questionToolName,
  requestCredentialToolName,
  listCredentialsToolName,
  resultToolName,
  effortToolName,
  messageToolName,
  openuiReferenceToolName,
  showUiToolName,
  subagentToolName,
  updateTasksToolName,
  proposeRuleToolName,
  loadToolsName,
]);

const readOnlyTools: ReadonlySet<string> = new Set([listAgentsToolName, askMentionedAgentToolName]);

const fileTools: ReadonlySet<string> = new Set([...editTools, ...lookupTools, ...searchTools]);

const unicodeSpaces = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

const ToolTarget = Schema.Struct({
  command: Schema.optional(Schema.String),
  path: Schema.optional(Schema.String),
});

const decodeTarget = Schema.decodeUnknownOption(ToolTarget);

const Questions = Schema.Struct({ questions: Schema.Array(ApprovalQuestion) });

const decodeQuestions = Schema.decodeUnknownEffect(Questions);

const EffortRequest = Schema.Struct({
  direction: EffortDirection,
  reason: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(effortNoteLimit)),
});

const decodeEffortRequest = Schema.decodeUnknownEffect(EffortRequest);

const ShownInterface = Schema.Struct({
  title: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(interfaceTitleLimit)),
  program: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(interfaceProgramLimit)),
});

const decodeShownInterface = Schema.decodeUnknownOption(ShownInterface);

const decodeResult = Schema.decodeUnknownEffect(Schema.Json);

const denial = (decision: AgentApprovalDecision) =>
  decision.message ?? "The user denied this request.";

// SAFETY: mirrors Pi's own path resolution (unicode spaces, a leading @, ~), and the resolved path is written back into the call, so the path Chef checks is the path the tool opens.
function piPath(cwd: string, path: string): string {
  const spaced = path.replace(unicodeSpaces, " ");
  const bare = spaced.startsWith("@") ? spaced.slice(1) : spaced;
  const expanded =
    bare === "~" ? homedir() : bare.startsWith("~/") ? join(homedir(), bare.slice(2)) : bare;

  return resolve(cwd, expanded);
}

function guarded(bridge: ChefBridge, toolName: string, path: string): boolean {
  return bridge.protectedDirectories.some((directory) => {
    const root = resolve(directory);

    // SAFETY: a recursive search rooted above a protected checkout reads into it too.
    return inside(root, path) || (searchTools.has(toolName) && inside(path, root));
  });
}

function gate(
  bridge: ChefBridge,
  toolName: string,
  command: string | undefined,
  path: string | undefined,
): Option.Option<AgentApprovalAction | undefined> {
  if (commandTools.has(toolName))
    return Option.some(command === undefined ? undefined : { kind: "command", command });

  if (editTools.has(toolName))
    return Option.some(path === undefined ? undefined : { kind: "file-edit", path });

  if (lookupTools.has(toolName) || searchTools.has(toolName))
    return guarded(bridge, toolName, path ?? bridge.cwd) ? Option.some(undefined) : Option.none();

  return Option.some(undefined);
}

export const verdict = (
  bridge: Pick<ChefBridge, "stop">,
  decision: AgentApprovalDecision,
  abort: () => void,
) => {
  if (decision.decision === "allow") return undefined;

  const reason = denial(decision);

  if (decision.interrupt) {
    bridge.stop(new Error(reason));
    abort();
  }

  return { block: true, reason };
};

const unaborted = () => new AbortController().signal;

export const chefExtension =
  (bridge: ChefBridge, promptSections: () => Readonly<Record<string, string>>): PiExtension =>
  (pi) => {
    pi.on("before_agent_start", ({ systemPromptOptions }) => {
      const sections = promptSections();

      Object.assign(systemPromptOptions.sections, sections);

      if (systemPromptOptions.forceSystemPrompt === undefined) return undefined;

      return {
        systemPrompt: [systemPromptOptions.forceSystemPrompt, ...Object.values(sections)]
          .filter(Boolean)
          .join("\n\n"),
      };
    });

    pi.on("tool_call", async (event, ctx) => {
      if (answeredTools.has(event.toolName) || readOnlyTools.has(event.toolName)) return undefined;

      const target = Option.getOrUndefined(decodeTarget(event.input));
      // SAFETY: only Pi's own file tools resolve `path` like this; another tool's `path` (an MCP server's, say) means whatever that tool defines, so it is passed on untouched.
      const path =
        target?.path === undefined || !fileTools.has(event.toolName)
          ? undefined
          : piPath(bridge.cwd, target.path);

      if (path !== undefined) Object.assign(event.input, { path });

      const gated = gate(bridge, event.toolName, target?.command, path);

      if (Option.isNone(gated)) return undefined;

      const decision = await bridge.ask({
        toolName: chefNames.get(event.toolName) ?? event.toolName,
        input: JSON.stringify(event.input),
        callId: event.toolCallId,
        action: gated.value,
        signal: ctx.signal ?? unaborted(),
      });

      return verdict(bridge, decision, () => ctx.abort());
    });
  };

const questionsSchema = {
  type: "object",
  additionalProperties: false,
  required: ["questions"],
  properties: {
    questions: {
      type: "array",
      minItems: 1,
      maxItems: 4,
      description: "The questions to ask, one decision each.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["question", "options", "multiSelect"],
        properties: {
          question: {
            type: "string",
            description: "The complete question, clear and specific, ending with a question mark.",
          },
          options: {
            type: "array",
            minItems: 2,
            maxItems: 4,
            description: "The choices offered. The user can always answer in their own words.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "description"],
              properties: {
                label: { type: "string", description: "A short label of one to five words." },
                description: { type: "string", description: "What this choice means." },
              },
            },
          },
          multiSelect: {
            type: "boolean",
            description: "Whether the user may pick several options.",
          },
        },
      },
    },
  },
};

export const questionTool = (bridge: ChefBridge): PiTool => ({
  name: questionToolName,
  label: "Ask the user",
  description:
    "Ask the user one to four multiple-choice questions when you need their decision to continue, and wait for their answers.",
  promptSnippet: "Ask the user multiple-choice questions and wait for their answers.",
  parameters: questionsSchema,
  execute: (toolCallId, params, signal, _update, ctx) =>
    runPromise(
      Effect.gen(function* () {
        const { questions } = yield* decodeQuestions(params);
        const decision = yield* Effect.promise(() =>
          bridge.ask({
            toolName: "AskUserQuestion",
            input: JSON.stringify(params),
            callId: toolCallId,
            questions,
            signal: signal ?? unaborted(),
          }),
        );

        if (decision.decision === "deny") {
          verdict(bridge, decision, () => ctx.abort());

          return { content: text(denial(decision)), details: undefined };
        }

        const answers = questions
          .map(({ question }) => `"${question}"="${decision.answers?.[question] ?? ""}"`)
          .join(", ");

        return {
          content: text(
            `The user answered your questions: ${answers}. Continue with these answers in mind.`,
          ),
          details: undefined,
        };
      }),
    ),
});

export const effortTool = (control: AgentEffortControl): PiTool => ({
  name: effortToolName,
  label: "Set effort",
  description: `Your reasoning effort for each turn starts at the level Chef's Auto effort chose from the request, before you saw the work. When the work turns out more open than that (an unknown cause, a race, several viable designs), ask to raise it; when it turns out mechanical, ask to lower it. Chef's Auto effort re-judges the work with your reason and picks the new level, which applies from your next step.`,
  promptSnippet: "Ask Auto to raise or lower your reasoning effort for the rest of this turn.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["direction", "reason"],
    properties: {
      direction: { type: "string", enum: [...EffortDirection.literals] },
      reason: {
        type: "string",
        maxLength: effortNoteLimit,
        description: "One short sentence on what about the work calls for more or less effort.",
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.gen(function* () {
        const { direction, reason } = yield* decodeEffortRequest(params);
        const result = yield* Effect.promise(() => control.request(direction, reason.trim()));

        return toolReply(result);
      }),
    ),
});

export const referenceTool = (interfaces: AgentInterfaces): PiTool => ({
  name: openuiReferenceToolName,
  label: "OpenUI reference",
  description:
    "Read the OpenUI Lang reference: syntax, every component's signature, actions and examples. Call it once before your first show_ui in a conversation.",
  promptSnippet: "Read the OpenUI Lang reference before showing an interface.",
  parameters: { type: "object", additionalProperties: false, properties: {} },
  execute: async () => ({ content: text(interfaces.reference), details: undefined }),
});

export interface InterfaceCalls {
  // SAFETY: returns false once the reply's limit is reached, so an over-eager agent is told to answer in text instead.
  readonly show: (callId: string, title: string, program: string) => boolean;
  // SAFETY: takes back an interface that streamed in but was refused, so the thread never keeps a program Chef did not accept.
  readonly withdraw: (callId: string) => void;
  readonly refusal: () => string | undefined;
}

export const showTool = (interfaces: AgentInterfaces, calls: InterfaceCalls): PiTool => ({
  name: showUiToolName,
  label: "Show interface",
  description: `Show the user an interactive interface written in OpenUI Lang, composed from any OpenUI components, in the chat. Follow Chef's interface rules: default to text, at most ${interfaces.limit} per reply, real data only, and never restate it in your messages. Call openui_reference first.`,
  promptSnippet: "Show the user an interactive interface written in OpenUI Lang.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["title", "program"],
    properties: {
      title: {
        type: "string",
        maxLength: interfaceTitleLimit,
        description: "A short name for the interface, read by screen readers.",
      },
      program: {
        type: "string",
        maxLength: interfaceProgramLimit,
        description: "The OpenUI Lang program, starting with root = Stack(...).",
      },
    },
  },
  execute: async (toolCallId, params) => {
    const shown = Option.getOrUndefined(decodeShownInterface(params));

    if (!shown) {
      calls.withdraw(toolCallId);

      return {
        content: text(
          `Pass a title of 1 to ${interfaceTitleLimit} characters and an OpenUI Lang program of 1 to ${interfaceProgramLimit} characters.`,
        ),
        details: undefined,
        isError: true,
      };
    }

    const invalid = calls.refusal() ?? interfaces.validate(shown.program);

    if (invalid) {
      calls.withdraw(toolCallId);

      return { content: text(invalid), details: undefined, isError: true };
    }

    if (!calls.show(toolCallId, shown.title.trim(), shown.program))
      return {
        content: text(
          `You already showed ${interfaces.limit} interfaces in this reply, the most Chef allows. Answer in text.`,
        ),
        details: undefined,
        isError: true,
      };

    return {
      content: text("Shown to the user in the chat. Don't describe or repeat it in your messages."),
      details: undefined,
    };
  },
});

export const resultTool = (
  schema: NonNullable<AgentRequest["schema"]>,
  submit: (value: Schema.Json) => ResultReply | undefined,
): PiTool => ({
  name: resultToolName,
  label: "Submit result",
  description:
    "Deliver your final result. Its arguments are the result, and they must match this tool's schema.",
  parameters: schema,
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.gen(function* () {
        const reply = submit(yield* decodeResult(params));

        if (reply)
          return {
            content: text(reply.text),
            details: undefined,
            isError: reply.status === "refused",
          };

        return { content: text("Result received."), details: undefined, terminate: true };
      }),
    ),
});

const decodeTasks = Schema.decodeUnknownEffect(Schema.Struct({ tasks: AgentTasks }));

export const tasksTool = (
  update: (tasks: ReadonlyArray<AgentTask>) => string | undefined,
): PiTool => ({
  name: updateTasksToolName,
  label: "Update tasks",
  description: `Show your task list as a checklist in this conversation. A task is a step of your own work, checked off as you finish it; it runs nothing and starts no conversation. Send the whole list each time, in order, with each task's status: pending, in-progress (one at a time) or done. Use it for work of three or more steps, update it as soon as a step changes, and leave it out for quick answers. At most ${agentTaskLimit} tasks.`,
  promptSnippet: "Track the steps of your own work as a checklist the user sees.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["tasks"],
    properties: {
      tasks: {
        type: "array",
        maxItems: agentTaskLimit,
        description: "The whole task list, in order. An empty list clears it.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["title", "status"],
          properties: {
            title: {
              type: "string",
              maxLength: agentTaskTitleLimit,
              description: "What the step does, in a few words, like Add the settings toggle.",
            },
            status: { type: "string", enum: ["pending", "in-progress", "done"] },
          },
        },
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      decodeTasks(params).pipe(
        Effect.map(({ tasks }) => {
          const refusal = update(tasks.map((task) => ({ ...task, title: task.title.trim() })));

          return refusal === undefined
            ? { content: text("Task list updated."), details: undefined }
            : { content: text(refusal), details: undefined, isError: true };
        }),
        Effect.catch(() =>
          Effect.succeed({
            content: text(
              `Pass tasks: a list of at most ${agentTaskLimit} items, each with a title of 1 to ${agentTaskTitleLimit} characters and a status of pending, in-progress or done.`,
            ),
            details: undefined,
            isError: true,
          }),
        ),
      ),
    ),
});

export interface ChefMessenger {
  readonly send: (text: string, callId: string, workDone?: boolean) => string | undefined;
}

const SentMessage = Schema.Struct({
  text: Schema.String,
  final: Schema.optional(Schema.Boolean),
  workDone: Schema.optional(Schema.Boolean),
});

const decodeSentMessage = Schema.decodeUnknownEffect(SentMessage);

export const messageTool = (messenger: ChefMessenger): PiTool => ({
  name: messageToolName,
  label: "Message the user",
  description: `Show the user one chat message. This is your only way to talk to the user: text you write outside ${messageToolName} stays in your work log. Each call is one chat bubble, delivered at once. Set final on your last message of the reply: the run ends right after it.`,
  promptSnippet:
    "Send the user a chat message: an acknowledgement, your result or a request for their attention.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["text"],
    properties: {
      text: {
        type: "string",
        minLength: 1,
        maxLength: sentMessageLimit,
        description:
          "The message, in Markdown. To show a local file, such as a screenshot, a video or a PDF, embed it as a Markdown image with its absolute path.",
      },
      final: {
        type: "boolean",
        description:
          "true for your last message of this reply; the run ends right after it. Leave it out for an acknowledgement or a message mid-task.",
      },
      workDone: {
        type: "boolean",
        description:
          "true, together with final, when you consider the work you were assigned finished: Chef then suggests opening or merging its pull request. Keep setting it on later replies while the work stays finished. Leave it out when work remains, you are blocked, or you need an answer from the user.",
      },
    },
  },
  execute: (toolCallId, params) =>
    runPromise(
      Effect.gen(function* () {
        const { text: message, workDone } = yield* decodeSentMessage(params);
        const trimmed = message.trim();

        const refusal = !trimmed
          ? "The message is empty, so nothing was sent. Write the message in text."
          : trimmed.length > sentMessageLimit
            ? `The message is longer than ${sentMessageLimit} characters, so nothing was sent. Split it into several ${messageToolName} calls, one topic each.`
            : messenger.send(trimmed, toolCallId, workDone);

        // SAFETY: final is read where the batch finishes (openPiSession), which ends the run once every message of the batch is delivered.
        return refusal === undefined
          ? { content: text("Delivered."), details: undefined }
          : { content: text(refusal), details: undefined, isError: true };
      }),
    ),
});

export const messagingGuidance = `${messageToolName} is your only way to talk to the user: each call shows one chat message. Text you write outside it stays in your work log, which the user rarely opens.
- Calling ${messageToolName} is how you reply, not a tool use: call it even when you are told not to use tools.
- When the request needs work (reading files, running commands, several steps), send a short acknowledgement of what you'll do in the same response as your first other tool call, not as a step of its own. When you can answer at once, skip it and send only the answer.
- While you work, do not report progress. Message the user only when you need their attention: a blocker you cannot resolve yourself, or something they must see or do.
- Finish with your result in ${messageToolName}. Split a long result into a few messages, one topic each. Never repeat what an earlier message already said.
- Send your last message with final set to true: the run ends right after it, so nothing you write afterwards is read. Add workDone when you consider the work you were assigned finished.
- To ask the user for a decision, use ${questionToolName} instead.`;

export const messagingGuidanceInMessage = `<system_reminder>
## Talking to the user
${messagingGuidance}
</system_reminder>`;

export const messagingReminder = `<system_reminder>Reply to the user only by calling ${messageToolName}, with final set to true on your last message.</system_reminder>`;

export const silentTurnRefusal =
  "The user isn't reading this turn, so nothing was shown to them. Each mission's result is already in its own conversation. Do any follow-up work with your other tools, then end your turn.";

export const silentTurnReminder = `<system_reminder>Chef started this turn, and you can't message the user in it: ${messageToolName} and ${showUiToolName} are refused. The user already has each mission's result in its own conversation. Do any follow-up work with your other tools, such as starting the next mission, then end your turn. Call ${questionToolName} only when you can't go on without the user's decision.</system_reminder>`;

export const steeringGuidance = `## Messages while you work
The user, other agents and Chef can send you messages while you work. Each one reaches you between your steps, wherever you are in the task. When one arrives, decide what it asks for:
- If it changes, corrects or adds to the work at hand, adjust your current work to it right away.
- If it describes a different task, finish your current work first, then do that task.
Acknowledge each message from the user right away with a short ${messageToolName} call, without final, that says what you'll do with it: adjust the current work now, or take it on after the current task. Then keep working in the same turn. A message that asks for nothing, like "ok" or "thanks", needs no acknowledgement.
Never drop a message: act on each one, now or next.`;

export const resultInstruction = `Deliver your final result by calling the ${resultToolName} tool once, with arguments that match its schema, and again each time its reply asks for a next step. Chef reads only those calls and discards any other reply. Calling ${resultToolName} is how you return the structured result, even when you are told not to use tools.`;
