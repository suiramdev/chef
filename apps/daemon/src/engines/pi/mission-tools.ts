import {
  askMentionedAgentToolName,
  EffortLevel,
  HandOffNote,
  handOffNoteLimit,
  ModelId,
  ProjectId,
} from "@chef/domain";
import { SendMessageCommand, StartMissionCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { AgentCollaborators, AgentMessages, AgentMissions } from "../../agents/request";
import { runPromise } from "../../shared/errors";
import type { PiTool } from "./sdk";
import { answer } from "./tool-reply";

const efforts = [...EffortLevel.literals, "auto"] as const;

const modelFields = {
  model: Schema.optionalKey(ModelId),
  effort: Schema.optionalKey(Schema.Literals(efforts)),
};

const modelParameters = (fallback: string) => ({
  model: {
    type: "string",
    description: `Optional. The model the Mission runs on, as provider/model, from the models available on its agent account. Leave it out ${fallback}.`,
  },
  effort: {
    type: "string",
    enum: [...efforts],
    description: `Optional. The reasoning effort the Mission runs at, one its model supports, or auto to let Chef pick it each turn. Leave it out ${fallback}; with model alone, the Mission runs at that model's default effort.`,
  },
});

const decodeCreate = Schema.decodeUnknownEffect(
  Schema.Struct({
    ...modelFields,
    prompt: StartMissionCommand.fields.prompt,
    projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
    subMission: Schema.optionalKey(Schema.Boolean),
    owner: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);

// SAFETY: starting a Mission creates worktrees and starts a run, so the tool follows the chat's approval mode; keep it out of the answered and read-only tools.
export const missionTool = (missions: AgentMissions): PiTool => ({
  name: "create_mission",
  label: "Start mission",
  description:
    "Start a new Chef Mission that works on its own, in a worktree, owned by an agent who answers in it. Started from a Mission, it takes this Mission's agent account, model, effort and approval mode, and its owner by default; started from your agent chat, it is yours by default and takes its owner agent's model and effort, then the account defaults. Pass model or effort to run it on a cheaper model for mechanical work, or a stronger model or higher effort for hard work; the owner keeps its instructions, skills and MCP servers. A model or effort the agent account doesn't offer starts nothing and returns what is available. It returns the new Mission's id and name as soon as it starts; the name is provisional until the Mission gets its title. The user follows it in its own conversation. If you started it for another agent, your chat gets its outcome when it is done or fails, in a turn where you can start follow-up work but can't message the user; a Mission with no agent reports to no one. Use it to split independent work, like one Mission per repository or per bug, or to hand work to another agent by making it the owner. From a Mission it is a Mission of its own unless you set subMission to list it under this one.",
  promptSnippet: "Start a new Chef Mission for independent work.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["prompt"],
    properties: {
      prompt: {
        type: "string",
        description:
          "The first message of the new Mission. Make it self-contained: the new Mission sees nothing of this chat.",
      },
      projectId: {
        anyOf: [{ type: "string" }, { type: "null" }],
        description:
          "The Project to run it in, by id. From a Mission, leave it out to use this Mission's Project; from your agent chat, choose one. null starts a Mission without a Project.",
      },
      owner: {
        anyOf: [{ type: "string" }, { type: "null" }],
        description:
          "The agent who owns the new Mission and answers in it, by name. Leave it out for the default: you in your agent chat, this Mission's owner in a Mission. null starts it with no agent.",
      },
      ...modelParameters(
        "to keep the default: this Mission's, then the owner agent's, then the account's",
      ),
      subMission: {
        type: "boolean",
        description:
          "Optional, from a Mission only. true lists the new Mission under this one in the sidebar; leave it out otherwise.",
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeCreate(params), ({ subMission, ...request }) =>
        answer(missions.start({ ...request, subMission: subMission ?? false })),
      ),
    ),
});

const decodeHandOff = Schema.decodeUnknownEffect(
  Schema.Struct({
    ...modelFields,
    mission: Schema.optionalKey(Schema.String),
    agent: Schema.String,
    note: HandOffNote,
  }),
);

const decodeTakeOver = Schema.decodeUnknownEffect(
  Schema.Struct({ mission: Schema.optionalKey(Schema.String), note: HandOffNote }),
);

const missionParameter = {
  type: "string",
  description:
    "The Mission, by id or exact name. Leave it out in a Mission to mean this Mission; from your agent chat, name it.",
} as const;

const noteParameter = (description: string) =>
  ({ type: "string", maxLength: handOffNoteLimit, description }) as const;

export const ownerTools = (missions: AgentMissions): PiTool[] => [
  {
    name: "hand_off_mission",
    label: "Hand off mission",
    description:
      "Hand a Mission you own to another agent, who becomes its owner, answers in its conversation and continues the work in the same workspaces. Only the Mission's current owner can hand it off. Handing off the Mission you are working in ends your turn, and the new owner starts with your note: finish your own work first, and put what the new owner and the user need to know in the note. Don't also send it as a message: the user hears from the last agent who works on the Mission. Pass model or effort to switch the Mission to them for the new owner's runs; a model or effort the Mission's agent account doesn't offer changes nothing and returns what is available.",
    promptSnippet: "Hand a Mission you own to another agent.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["agent", "note"],
      properties: {
        mission: missionParameter,
        agent: { type: "string", description: "The agent who takes the Mission over, by name." },
        note: noteParameter(
          "Where the work stands and what is left to do, for the new owner. It is shown in the Mission's conversation, in place of a message from you.",
        ),
        ...modelParameters("to keep the Mission's, then the new owner's, then the account's"),
      },
    },
    execute: (_toolCallId, params) =>
      runPromise(
        Effect.flatMap(decodeHandOff(params), (request) => answer(missions.handOff(request))),
      ),
  },
  {
    name: "take_over_mission",
    label: "Take over mission",
    description:
      "Make yourself the owner of a Mission, who answers in its conversation and continues the work in its workspaces. Only take over a Mission when the user asks you to, in your chat or in the Mission; never on your own initiative, even for a Mission with no agent. You get a turn in the Mission with your note once its current run ends: do the work there, not here.",
    promptSnippet: "Take over a Mission when the user asks you to.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["note"],
      properties: {
        mission: missionParameter,
        note: noteParameter(
          "What the user asked of you and what you will do first. It is shown in the Mission's conversation and starts your turn in it.",
        ),
      },
    },
    execute: (_toolCallId, params) =>
      runPromise(
        Effect.flatMap(decodeTakeOver(params), (request) => answer(missions.takeOver(request))),
      ),
  },
];

const colleagueRule =
  "The receiver weighs your message like a colleague's, not the user's: it won't merge, push, delete or message people on your say-so alone.";

const loopRule =
  "Chef stops a runaway exchange: at most 4 messages back and forth in one exchange, never the same message twice in one, and at most 20 messages between two agents in 5 minutes; a message from the user starts fresh.";

const decodeAgentMessage = Schema.decodeUnknownEffect(
  Schema.Struct({
    agent: Schema.String,
    message: SendMessageCommand.fields.prompt,
    ask: Schema.optionalKey(Schema.Boolean),
  }),
);

export const agentMessageTool = (messages: AgentMessages): PiTool => ({
  name: "message_agent",
  label: "Message agent",
  description: `Post a message in another Chef agent's chat, signed with your name and avatar: it starts that agent's turn, or reaches its running turn. Use it to ask a colleague a question, share information or hand over context. With ask, the other agent's last message of that turn comes back to you here as a new message, and starts your turn; without it, nothing comes back unless the other agent chooses to answer. Chef saves the message and returns at once, so end your turn instead of waiting for an answer. ${colleagueRule} ${loopRule}`,
  promptSnippet: "Post a message in another agent's chat, optionally asking for an answer.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["agent", "message"],
    properties: {
      agent: { type: "string", description: "The agent to message, by name." },
      message: {
        type: "string",
        description:
          "The message. Make it self-contained: the other agent sees nothing of this chat.",
      },
      ask: {
        type: "boolean",
        description:
          "true sends the other agent's answer back to you when its turn ends; leave it out otherwise.",
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeAgentMessage(params), ({ ask, ...request }) =>
        answer(messages.toAgent({ ...request, ask: ask ?? false })),
      ),
    ),
});

const decodeMissionMessage = Schema.decodeUnknownEffect(
  Schema.Struct({ mission: Schema.String, message: SendMessageCommand.fields.prompt }),
);

export const missionMessageTool = (messages: AgentMessages): PiTool => ({
  name: "message_mission",
  label: "Message mission",
  description: `Post a message in a Chef Mission's conversation, signed with your name and avatar, to give context, share information, give instructions or steer the work. Its owner agent, or Pi when it has no agent, receives it like a user's message: it starts a turn, or reaches the running one. Posting never makes you the Mission's owner, and nothing comes back to you unless its owner messages you. You can post only in Missions of Projects you are available in. Chef saves the message and returns at once. ${colleagueRule} ${loopRule}`,
  promptSnippet: "Post a message in a Mission's conversation.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["mission", "message"],
    properties: {
      mission: { type: "string", description: "The Mission, by id or by its exact name." },
      message: {
        type: "string",
        description:
          "The message. Make it self-contained: the Mission's agent sees nothing of this chat.",
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeMissionMessage(params), (request) =>
        answer(messages.toMission(request)),
      ),
    ),
});

const decodeCollaborator = Schema.decodeUnknownEffect(Schema.Struct({ agent: Schema.String }));

export const collaboratorTool = (collaborators: AgentCollaborators): PiTool => ({
  name: askMentionedAgentToolName,
  label: "Ask mentioned agent",
  description:
    "Ask an agent the user mentioned in this message for its own answer in this conversation. It reads the conversation and the workspaces, can't change anything, and its answer comes back to you as a new message. Use it only when the user wants that agent's view here. When the user wants the agent to do work, start a Mission it owns with create_mission instead. You keep answering this conversation either way. It returns at once, so end your turn instead of waiting for the answer.",
  promptSnippet: "Ask an agent the user mentioned for its view, read-only, in this conversation.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["agent"],
    properties: {
      agent: { type: "string", description: "The mentioned agent, by name." },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeCollaborator(params), ({ agent }) => answer(collaborators.ask(agent))),
    ),
});
