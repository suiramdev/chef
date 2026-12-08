import { AgentConversation, ProjectId } from "@chef/domain";
import { StartMissionCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { AgentMissions, AgentConversations } from "../../agents/request";
import { runPromise } from "../../shared/errors";
import type { PiTool } from "./sdk";
import { answer } from "./tool-reply";

const decodeCreate = Schema.decodeUnknownEffect(
  Schema.Struct({
    prompt: StartMissionCommand.fields.prompt,
    projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
    subMission: Schema.optionalKey(Schema.Boolean),
  }),
);

// SAFETY: starting a Mission creates worktrees and starts a run, so the tool follows the chat's approval mode; keep it out of the answered and read-only tools.
export const missionTool = (missions: AgentMissions): PiTool => ({
  name: "create_mission",
  label: "Start mission",
  description:
    "Start a new Chef Mission that works on its own, in a worktree, with this Mission's agent account, model, effort and approval mode. It returns the new Mission's id and name as soon as it starts; the name is provisional until the Mission gets its title. You get no result back from its run. Use it to split independent work, like one Mission per repository or per bug; it is a Mission of its own unless you set subMission to list it under this one. To delegate work that reports back to you, use start_conversation instead.",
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
          "The Project to run it in. Leave it out to use this Mission's Project; null starts a Mission without a Project.",
      },
      subMission: {
        type: "boolean",
        description:
          "Optional. true lists the new Mission under this one in the sidebar; leave it out otherwise.",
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

const decodeConversation = Schema.decodeUnknownEffect(
  Schema.Struct({
    title: AgentConversation.fields.title,
    brief: AgentConversation.fields.brief,
    assignee: Schema.String,
    access: Schema.optionalKey(AgentConversation.fields.access),
  }),
);

// SAFETY: a conversation starts a run of its own, so the tool follows the chat's approval mode like create_mission; keep it out of the answered and read-only tools.
export const conversationTool = (conversations: AgentConversations): PiTool => ({
  name: "start_conversation",
  label: "Start conversation",
  description:
    "Start a new conversation in this Mission and delegate it to an agent: the agent you assign works in it on its own, from your brief, while the user can follow and join it. Chef saves it and returns at once, so end your turn instead of waiting. When the agent finishes, its result comes back to you in this conversation as a new message. Conversations survive Stop and restarts. This is not a to-do list: track your own steps with update_tasks. Use create_mission instead for work that can ship as its own pull request. An edit conversation may change the shared workspace, and only one runs at a time; a read conversation only reads files and runs beside them.",
  promptSnippet:
    "Start a conversation in this Mission and delegate it to an agent, who reports back.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["title", "brief", "assignee"],
    properties: {
      title: { type: "string", description: "The conversation's name, a few words." },
      brief: {
        type: "string",
        description:
          "Everything the assignee needs: the goal, the relevant files, constraints and what done looks like. Make it self-contained: the assignee sees nothing of this chat.",
      },
      assignee: {
        type: "string",
        description:
          "The agent who works in the conversation: Pi, or one of this chat's agents, by name.",
      },
      access: {
        type: "string",
        enum: [...AgentConversation.fields.access.literals],
        description:
          "edit (the default) lets the agent run commands and change files; read only lets it read.",
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeConversation(params), ({ access, ...conversation }) =>
        answer(conversations.create({ ...conversation, access: access ?? "edit" })),
      ),
    ),
});
