import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { ApprovalQuestion, EffortDirection, EffortLevel, effortNoteLimit } from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import type {
  AgentApprovalAction,
  AgentApprovalDecision,
  AgentApprovalRequest,
  AgentConsult,
  AgentDelegate,
  AgentEffortControl,
  AgentRequest,
} from "../../agents/request";
import { runPromise } from "../../shared/errors";
import { inside } from "../../threads/approvals/path-guards";
import type { PiExtension, PiTool } from "./sdk";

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

const chefNames: ReadonlyMap<string, string> = new Map(
  [...chefTools].flatMap(([chef, names]) => names.map((name) => [name, chef] as const)),
);

const questionToolName = "ask_user_question";
const delegateToolName = "delegate";
const consultToolName = "ask_agent";
const effortToolName = "set_effort";
export const resultToolName = "submit_result";

const commandTools: ReadonlySet<string> = new Set(["bash", "powershell"]);
const editTools: ReadonlySet<string> = new Set(["edit", "write"]);
const lookupTools: ReadonlySet<string> = new Set(["read", "ls"]);
const searchTools: ReadonlySet<string> = new Set(["grep", "find"]);

// SAFETY: consulting an agent is a conversation, not an action; what the consulted agent then does goes through its own approvals.
const answeredTools: ReadonlySet<string> = new Set([
  consultToolName,
  questionToolName,
  resultToolName,
  effortToolName,
]);

const fileTools: ReadonlySet<string> = new Set([...editTools, ...lookupTools, ...searchTools]);

const unicodeSpaces = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

const ToolTarget = Schema.Struct({
  command: Schema.optional(Schema.String),
  path: Schema.optional(Schema.String),
});

const decodeTarget = Schema.decodeUnknownOption(ToolTarget);

const Questions = Schema.Struct({ questions: Schema.Array(ApprovalQuestion) });

const decodeQuestions = Schema.decodeUnknownEffect(Questions);

const Delegation = Schema.Struct({
  task: Schema.String,
  tools: Schema.optional(Schema.Array(Schema.String)),
  effort: Schema.optional(EffortLevel),
});

const EffortRequest = Schema.Struct({
  direction: EffortDirection,
  reason: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(effortNoteLimit)),
});

const decodeEffortRequest = Schema.decodeUnknownEffect(EffortRequest);

const decodeDelegation = Schema.decodeUnknownEffect(Delegation);

const Consultation = Schema.Struct({ agent: Schema.String, message: Schema.String });

const decodeConsultation = Schema.decodeUnknownEffect(Consultation);

const decodeResult = Schema.decodeUnknownEffect(Schema.Json);

const text = (value: string) => [{ type: "text" as const, text: value }];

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

const verdict = (bridge: ChefBridge, decision: AgentApprovalDecision, abort: () => void) => {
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
  (bridge: ChefBridge): PiExtension =>
  (pi) => {
    pi.on("tool_call", async (event, ctx) => {
      if (answeredTools.has(event.toolName)) return undefined;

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

const delegationProperties = {
  task: { type: "string", description: "The self-contained task for the child run." },
  tools: {
    type: "array",
    items: { type: "string" },
    description: "The tools the child run may use.",
  },
};

const childEffortProperty = (levels: readonly EffortLevel[]) => ({
  type: "string",
  enum: [...levels],
  description:
    "The reasoning effort the child run starts at; defaults to yours. Pick higher for open problems, lower for mechanical work.",
});

const delegationSchema = (autoEffortLevels: readonly EffortLevel[] | undefined) => ({
  type: "object",
  additionalProperties: false,
  required: ["task"],
  properties: autoEffortLevels
    ? { ...delegationProperties, effort: childEffortProperty(autoEffortLevels) }
    : delegationProperties,
});

export const delegateTool = (delegate: AgentDelegate): PiTool => ({
  name: delegateToolName,
  label: "Delegate",
  description: delegate.description,
  promptSnippet: "Hand a self-contained task to a child run that Chef supervises.",
  parameters: delegationSchema(delegate.autoEffortLevels),
  execute: (_toolCallId, params, signal) =>
    runPromise(
      Effect.gen(function* () {
        const { task, tools, effort } = yield* decodeDelegation(params);
        const result = yield* Effect.promise(() => delegate.run(task, tools, signal, effort));

        return { content: text(result.text), details: undefined, isError: result.isError };
      }),
    ),
});

export const consultTool = (agents: AgentConsult): PiTool => ({
  name: consultToolName,
  label: "Ask agent",
  description: agents.description,
  promptSnippet: "Ask another agent of this chat for an answer, or hand it part of the work.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["agent", "message"],
    properties: {
      agent: {
        type: "string",
        enum: [...agents.roster],
        description: "The agent to ask, by name.",
      },
      message: {
        type: "string",
        description:
          "Your question or request, self-contained: the agent reads this message and the chat, not your own reasoning.",
      },
    },
  },
  execute: (_toolCallId, params, signal) =>
    runPromise(
      Effect.gen(function* () {
        const { agent, message } = yield* decodeConsultation(params);
        const result = yield* Effect.promise(() => agents.ask(agent, message, signal));

        return { content: text(result.text), details: undefined, isError: result.isError };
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

        return { content: text(result.text), details: undefined, isError: result.isError };
      }),
    ),
});

export const resultTool = (
  schema: NonNullable<AgentRequest["schema"]>,
  submit: (value: Schema.Json) => void,
): PiTool => ({
  name: resultToolName,
  label: "Submit result",
  description:
    "Deliver your final result. Its arguments are the result, and they must match this tool's schema.",
  parameters: schema,
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.gen(function* () {
        submit(yield* decodeResult(params));

        return { content: text("Result received."), details: undefined, terminate: true };
      }),
    ),
});

export const resultInstruction = `Deliver your final result by calling the ${resultToolName} tool once, with arguments that match its schema. Chef reads only that call and discards any other reply. Calling ${resultToolName} is how you return the structured result, even when you are told not to use tools.`;
