/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import type { ToolActivity } from "@chef/domain";

import { stoppedCliMessage } from "../src/engines/claude/ClaudeSession";
import {
  assistant,
  startMessage,
  text,
  toolResult,
  withControlledClaude,
  type WireMessage,
} from "./controlled-claude";

const backgroundCommand: ToolActivity = {
  callId: "call-background",
  toolName: "Bash",
  status: "running",
  operation: { command: "sleep 20 && echo BG_DONE" },
};

const firstTurnStartsBackgroundMission: WireMessage[] = [
  startMessage("msg-start"),
  assistant("msg-start", [
    {
      type: "tool_use",
      id: "call-background",
      name: "Bash",
      input: { command: "sleep 20 && echo BG_DONE", run_in_background: true },
    },
  ]),
  {
    type: "system",
    subtype: "background_missions_changed",
    missions: [
      { mission_id: "mission-1", mission_type: "local_bash", description: "Sleep then echo" },
    ],
  },
  {
    type: "system",
    subtype: "mission_started",
    mission_id: "mission-1",
    tool_use_id: "call-background",
    description: "Sleep then echo",
    mission_type: "local_bash",
    is_backgrounded: true,
  },
  toolResult("call-background"),
  text("started"),
];

const missionSettles: WireMessage[] = [
  {
    type: "system",
    subtype: "mission_notification",
    mission_id: "mission-1",
    tool_use_id: "call-background",
    status: "completed",
    output_file: "/tmp/mission-1.output",
    summary: "Background command completed (exit code 0)",
  },
  { type: "system", subtype: "background_missions_changed", missions: [] },
];

function recorder() {
  const activities: ToolActivity[] = [];
  const checkpoints = new Map<string, ToolActivity[]>();
  const texts: string[] = [];

  return {
    activities,
    checkpoints,
    texts,
    onToolActivity: async (activity: ToolActivity) => {
      activities.push(structuredClone(activity));
    },
    onText: async (value: string) => {
      texts.push(value);
      checkpoints.set(value, structuredClone(activities));
    },
  };
}

describe("Claude background missions through the official SDK and controlled CLI", () => {
  test("keeps the run alive past the turn's result until the follow-up turn a background mission wakes up", async () => {
    const observed = recorder();
    await withControlledClaude(async (run) => {
      await run(
        {
          steps: firstTurnStartsBackgroundMission,
          later: [...missionSettles, startMessage("msg-follow-up"), text("BG_DONE")],
        },
        observed,
      );
    });

    expect(observed.texts).toEqual(["started", "\n\n", "BG_DONE"]);
    expect(observed.checkpoints.get("started")).toEqual([backgroundCommand]);
    expect(observed.activities).toEqual([
      backgroundCommand,
      { ...backgroundCommand, status: "completed" },
    ]);
  });

  test("still answers approvals asked by the follow-up turn", async () => {
    const approvals: string[] = [];
    await withControlledClaude(async (run) => {
      await run(
        {
          decision: "allow",
          steps: firstTurnStartsBackgroundMission,
          later: [
            ...missionSettles,
            startMessage("msg-follow-up"),
            {
              type: "control_request",
              request_id: "follow-up-approval",
              request: {
                subtype: "can_use_tool",
                tool_name: "Bash",
                tool_use_id: "call-after",
                input: { command: "echo AFTER" },
                permission_suggestions: [],
              },
            },
            text("approved"),
          ],
        },
        {
          onApproval: async (request) => {
            approvals.push(request.toolName);

            return { decision: "allow" };
          },
        },
      );
    });

    expect(approvals).toEqual(["Bash"]);
  });

  test("reports a stop while waiting on background work as a cancelled run, not a completed one", async () => {
    const controller = new AbortController();
    const outcome = withControlledClaude((run) =>
      run(
        { steps: firstTurnStartsBackgroundMission },
        {
          signal: controller.signal,
          onUsage: async (report) => {
            if (report) controller.abort(new Error("Stopped by the user."));
          },
        },
      ),
    );

    await expect(outcome).rejects.toThrow(stoppedCliMessage);
  });

  test("ends every stop with the same stopped-CLI message, whichever the SDK notices first", async () => {
    const stops = await withControlledClaude(async (run) => {
      const messages: string[] = [];

      for (let attempt = 0; attempt < 12; attempt++)
        for (const stopOn of ["text", "result"] as const) {
          const controller = new AbortController();
          const stop = () => controller.abort(new Error("Stopped by the user."));

          messages.push(
            await run(
              stopOn === "text"
                ? { holdOpen: true, steps: [startMessage("msg-held"), text("held")] }
                : { steps: firstTurnStartsBackgroundMission },
              {
                signal: controller.signal,
                onText: async () => {
                  if (stopOn === "text") stop();
                },
                onUsage: async (report) => {
                  if (report && stopOn === "result") stop();
                },
              },
            ).then(
              () => "completed",
              (cause: unknown) => (cause instanceof Error ? cause.message : String(cause)),
            ),
          );
        }

      return messages;
    });

    expect(new Set(stops)).toEqual(new Set([stoppedCliMessage]));
    expect(stops).toHaveLength(24);
  }, 60_000);
});
