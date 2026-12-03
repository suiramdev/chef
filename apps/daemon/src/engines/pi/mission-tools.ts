import { ProjectId } from "@chef/domain";
import { StartMissionCommand } from "@chef/protocol";
import { Effect, Schema } from "effect";

import type { AgentMissions } from "../../agents/request";
import { runPromise } from "../../shared/errors";
import type { PiTool } from "./sdk";
import { toolReply } from "./tool-reply";

export const createMissionToolName = "create_mission";

const decodeCreate = Schema.decodeUnknownEffect(
  Schema.Struct({
    prompt: StartMissionCommand.fields.prompt,
    projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
  }),
);

// SAFETY: starting a Mission creates worktrees and starts a run, so the tool follows the chat's approval mode; keep it out of the answered and read-only tools.
export const missionTool = (missions: AgentMissions): PiTool => ({
  name: createMissionToolName,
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
        Effect.map(
          Effect.promise(() => missions.start(prompt, projectId)),
          toolReply,
        ),
      ),
    ),
});
