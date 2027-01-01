import {
  subagentAnswerLimit,
  subagentParallelLimit,
  subagentTaskLimit,
  subagentToolName,
} from "@chef/domain";
import { Effect, Schema } from "effect";

import type { AgentSubagents, AgentSubagentTask } from "../../../agents/request";
import { runPromise } from "../../../shared/errors";
import type { ChefTool } from "./tool";
import { text, toolReply } from "./tool-reply";

export const SubagentTask = Schema.Struct({
  task: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(subagentTaskLimit)),
  readOnly: Schema.optionalKey(Schema.Boolean),
});

const SubagentTasks = Schema.Struct({
  tasks: Schema.Array(SubagentTask).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(subagentParallelLimit),
  ),
});

export const subagentTask = ({ task, readOnly }: typeof SubagentTask.Type): AgentSubagentTask => ({
  task: task.trim(),
  readOnly: readOnly ?? false,
});

const decodeTasks = Schema.decodeUnknownEffect(SubagentTasks);

export const subagentTool = (subagents: AgentSubagents): ChefTool => ({
  name: subagentToolName,
  label: "Run sub-agents",
  description: `Run one or more sub-agents and wait for their answers, which come back as this tool's result. A sub-agent is a short-lived worker with a fresh context: it sees only the task you give it, the workspace and its tools, not this conversation. Use it to keep your own context small (explore a large codebase, review a set of files, track down where something is done) and to run independent pieces of work at the same time: the tasks of one call run in parallel, at most ${subagentParallelLimit} at once. Each answer is cut to ${subagentAnswerLimit} characters. Sub-agents run on your model, except that readOnly tasks run on the user's exploration model when one is set. They follow this chat's approval mode, can't ask the user questions and can't start sub-agents of their own. Parallel tasks share the workspace, so never give two of them the same files to change.`,
  promptSnippet:
    "Run sub-agents with a fresh context on self-contained tasks and get their answers.",
  parameters: {
    type: "object",
    additionalProperties: false,
    required: ["tasks"],
    properties: {
      tasks: {
        type: "array",
        minItems: 1,
        maxItems: subagentParallelLimit,
        description: "The tasks, one sub-agent each; they run in parallel.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["task"],
          properties: {
            task: {
              type: "string",
              maxLength: subagentTaskLimit,
              description:
                "Everything the sub-agent needs: the goal, the relevant files, the constraints and what its answer should contain. Make it self-contained: the sub-agent sees nothing of this conversation.",
            },
            readOnly: {
              type: "boolean",
              description:
                "true for a task that only reads: the sub-agent gets only the read, grep, find and ls tools, and no skills. Leave it out to give it every tool, including commands and file edits.",
            },
          },
        },
      },
    },
  },
  execute: (toolCallId, params, signal) =>
    runPromise(
      decodeTasks(params).pipe(
        Effect.flatMap(({ tasks }) =>
          Effect.promise(() => subagents.run(tasks.map(subagentTask), toolCallId, signal)),
        ),
        Effect.map(toolReply),
        Effect.catch(() =>
          Effect.succeed({
            content: text(
              `Pass tasks: a list of 1 to ${subagentParallelLimit} items, each with a task of 1 to ${subagentTaskLimit} characters and an optional readOnly flag.`,
            ),
            details: undefined,
            isError: true,
          }),
        ),
      ),
    ),
});
