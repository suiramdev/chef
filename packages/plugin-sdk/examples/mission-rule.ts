import { definePlugin } from "@usechef/plugin-sdk/daemon";

export default definePlugin((chef) => {
  chef.operation("mission.start", (next, mission) => {
    if (/\bproduction\b/i.test(mission.prompt))
      throw new Error("Ask the team before you change production, then leave that word out.");

    return next({
      ...mission,
      approvalMode: mission.startedBy.type === "user" ? mission.approvalMode : "ask",
      prompt: `${mission.prompt}\n\nRun the tests before you finish.`,
    });
  });
});
