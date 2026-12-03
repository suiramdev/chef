import { MissionTask, ProjectId } from "@chef/domain";
import { StartMissionCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { AgentMissions, AgentTasks } from "../../agents/request";
import { runPromise } from "../../shared/errors";
import type { PiTool } from "./sdk";
import { answer } from "./tool-reply";

const decodeCreate = Schema.decodeUnknownEffect(
  Schema.Struct({
    prompt: StartMissionCommand.fields.prompt,
    projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
  }),
);

// SAFETY: starting a Mission creates worktrees and starts a run, so the tool follows the chat's approval mode; keep it out of the answered and read-only tools.
export const missionTool = (missions: AgentMissions): PiTool => ({
  name: "create_mission",
  label: "Start mission",
  description:
    "Start a new Chef Mission that works on its own, in a worktree, with this Mission's agent account, model, effort and approval mode. It returns the new Mission's id and name as soon as it starts; the name is provisional until the Mission gets its title. You get no result back from its run. Use it to split independent work, like one Mission per repository or per bug.",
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
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeCreate(params), ({ prompt, projectId }) =>
        answer(missions.start(prompt, projectId)),
      ),
    ),
});

const decodeTask = Schema.decodeUnknownEffect(
  Schema.Struct({
    title: MissionTask.fields.title,
    brief: MissionTask.fields.brief,
    assignee: Schema.String,
    access: Schema.optionalKey(MissionTask.fields.access),
  }),
);

// SAFETY: a task starts a run of its own, so the tool follows the chat's approval mode like create_mission; keep it out of the answered and read-only tools.
export const taskTool = (tasks: AgentTasks): PiTool => ({
  name: "create_task",
  label: "Create task",
  description:
    "Hand work off as a task that runs on its own, in a thread of its own in this Mission, as the agent you assign; Chef saves it and returns at once, so end your turn instead of waiting. When the task ends, its result comes back to you in this thread as a new message. Tasks survive Stop and restarts. Use a task for work that changes files, takes long or must survive restarts; use ask_agent for quick questions that need an answer now, and create_mission for work that can ship as its own pull request. An edit task may change the shared workspace, and only one edit task runs at a time; a read task only reads files and runs beside them.",
  promptSnippet: "Hand work off as a task that runs on its own and reports back.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["title", "brief", "assignee"],
    properties: {
      title: { type: "string", description: "A short title for the task, a few words." },
      brief: {
        type: "string",
        description:
          "Everything the assignee needs: the goal, the relevant files, constraints and what done looks like. Make it self-contained: the assignee sees nothing of this chat.",
      },
      assignee: {
        type: "string",
        description: "Who does the task: Pi, or one of this chat's agents, by name.",
      },
      access: {
        type: "string",
        enum: [...MissionTask.fields.access.literals],
        description:
          "edit (the default) lets the task run commands and change files; read only lets it read.",
      },
    },
  },
  execute: (_toolCallId, params) =>
    runPromise(
      Effect.flatMap(decodeTask(params), ({ access, ...task }) =>
        answer(tasks.create({ ...task, access: access ?? "edit" })),
      ),
    ),
});
