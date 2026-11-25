import {
  Bot,
  BotApprovalMode,
  botDescriptionLimit,
  botInstructionsLimit,
  botTitleLimit,
  EffortLevel,
} from "@chef/domain";
import { Effect, Schema } from "effect";

import type { AgentManager, AgentToolReply } from "../../agents/request";
import { runPromise } from "../../shared/errors";
import type { PiTool } from "./sdk";

export const listAgentsToolName = "list_agents";

const settingFields = {
  name: Schema.optionalKey(Bot.fields.name),
  title: Schema.optionalKey(Bot.fields.title),
  description: Schema.optionalKey(Bot.fields.description),
  instructions: Schema.optionalKey(Bot.fields.instructions),
  model: Schema.optionalKey(Bot.fields.model),
  effort: Schema.optionalKey(Bot.fields.effort),
  approvalMode: Schema.optionalKey(Bot.fields.approvalMode),
  availability: Schema.optionalKey(Bot.fields.availability),
  skills: Schema.optionalKey(Bot.fields.skills),
  mcpServers: Schema.optionalKey(Bot.fields.mcpServers),
};

const decodeCreate = Schema.decodeUnknownEffect(
  Schema.Struct({ ...settingFields, name: Bot.fields.name, title: Bot.fields.title }),
);

const decodeUpdate = Schema.decodeUnknownEffect(
  Schema.Struct({ ...settingFields, agent: Schema.String }),
);

const decodeDelete = Schema.decodeUnknownEffect(Schema.Struct({ agent: Schema.String }));

const nameList = { type: "array", items: { type: "string" } };

const settingProperties = {
  name: {
    type: "string",
    maxLength: 64,
    description:
      "The agent's name, unique among agents; users mention it as @name. One short word is best.",
  },
  title: {
    type: "string",
    maxLength: botTitleLimit,
    description: "Its role in a few words, like Code reviewer.",
  },
  description: {
    type: "string",
    maxLength: botDescriptionLimit,
    description: "One sentence on what it does and when to call on it.",
  },
  instructions: {
    type: "string",
    maxLength: botInstructionsLimit,
    description: "How the agent works: its role, its method and what it must not do.",
  },
  model: {
    anyOf: [{ type: "string" }, { type: "null" }],
    description: "A model id as provider/model, or null for Pi's default model.",
  },
  effort: {
    anyOf: [{ type: "string", enum: [...EffortLevel.literals] }, { type: "null" }],
    description: "The reasoning effort, or null for the model's default.",
  },
  approvalMode: {
    type: "string",
    enum: [...BotApprovalMode.literals],
    description:
      "ask: the agent always asks before acting. auto: it follows the chat's approval mode.",
  },
  availability: {
    description: "Where users can call on the agent.",
    anyOf: [
      {
        type: "object",
        additionalProperties: false,
        required: ["type"],
        properties: { type: { type: "string", enum: ["everywhere", "outside-projects"] } },
      },
      {
        type: "object",
        additionalProperties: false,
        required: ["type", "projectIds"],
        properties: {
          type: { type: "string", enum: ["selected-projects"] },
          projectIds: { ...nameList, description: "The ids of the projects it is available in." },
        },
      },
    ],
  },
  skills: {
    description: "Which installed skills the agent loads.",
    anyOf: [
      {
        type: "object",
        additionalProperties: false,
        required: ["type"],
        properties: { type: { type: "string", enum: ["all", "none"] } },
      },
      {
        type: "object",
        additionalProperties: false,
        required: ["type", "names"],
        properties: {
          type: { type: "string", enum: ["selected"] },
          names: { ...nameList, description: "The skill names." },
        },
      },
    ],
  },
  mcpServers: { ...nameList, description: "The MCP servers the agent reaches, by name." },
};

const agentProperty = {
  type: "string",
  description: "The agent's current name, as list_agents shows it.",
};

const text = (value: string) => [{ type: "text" as const, text: value }];

const answer = (reply: Promise<AgentToolReply>) =>
  Effect.map(
    Effect.promise(() => reply),
    (result) => ({
      content: text(result.text),
      details: undefined,
      isError: result.isError,
    }),
  );

export const agentTools = (manager: AgentManager): PiTool[] => [
  {
    name: listAgentsToolName,
    label: "List agents",
    description:
      "List Chef's agents with their settings. Pi, the default agent, is not one of them.",
    promptSnippet: "List Chef's agents and their settings.",
    parameters: { type: "object", additionalProperties: false, properties: {} },
    execute: () => runPromise(answer(manager.list())),
  },
  {
    name: "create_agent",
    label: "Create agent",
    description:
      "Create a Chef agent. Fields you leave out take their defaults: empty description and instructions, Pi's default model and effort, auto approvals, available everywhere, every skill, no MCP server.",
    promptSnippet: "Create a Chef agent.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["name", "title"],
      properties: settingProperties,
    },
    execute: (_toolCallId, params) =>
      runPromise(
        Effect.flatMap(decodeCreate(params), (settings) => answer(manager.create(settings))),
      ),
  },
  {
    name: "update_agent",
    label: "Edit agent",
    description:
      "Change a Chef agent's settings. Pass only the fields to change; name renames the agent.",
    promptSnippet: "Change a Chef agent's settings.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["agent"],
      properties: { agent: agentProperty, ...settingProperties },
    },
    execute: (_toolCallId, params) =>
      runPromise(
        Effect.flatMap(decodeUpdate(params), ({ agent, ...patch }) =>
          answer(manager.update(agent, patch)),
        ),
      ),
  },
  {
    name: "delete_agent",
    label: "Delete agent",
    description:
      "Delete a Chef agent. Its past messages stay in their chats. Confirm with the user first.",
    promptSnippet: "Delete a Chef agent.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["agent"],
      properties: { agent: agentProperty },
    },
    execute: (_toolCallId, params) =>
      runPromise(
        Effect.flatMap(decodeDelete(params), ({ agent }) => answer(manager.remove(agent))),
      ),
  },
];
