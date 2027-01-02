import { definePlugin } from "@usechef/plugin-sdk/daemon";

import type { Decision, DecisionsApi } from "./api";

export default definePlugin<DecisionsApi>((chef) => {
  const saved = async () => (await chef.storage.get<ReadonlyArray<Decision>>("decisions")) ?? [];

  let last: Promise<unknown> = Promise.resolve();

  const record = (decision: Decision) => {
    const recorded = last.then(async () => {
      const decisions = [...(await saved()), decision];

      await chef.storage.set("decisions", decisions);
      chef.emit("recorded", decision);

      return decisions.length;
    });

    last = recorded.catch(() => undefined);

    return recorded;
  };

  chef.method("list", saved, { access: "read" });

  chef.tool<{ text?: unknown; reason?: unknown }>({
    name: "record_decision",
    label: "Record a decision",
    description: "Record a decision the user made, so later missions follow it.",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "What was decided, in one sentence" },
        reason: { type: "string", description: "Why" },
      },
      required: ["text", "reason"],
    },
    async run({ text, reason }) {
      if (typeof text !== "string" || text.trim() === "")
        throw new Error("Say what was decided, in one sentence.");

      const count = await record({
        text,
        reason: typeof reason === "string" ? reason : "",
        at: new Date().toISOString(),
      });

      return `Recorded "${text}". Decisions so far: ${count}.`;
    },
  });

  chef.tool({
    name: "list_decisions",
    label: "List decisions",
    description: "List the decisions the user made in earlier missions.",
    parameters: { type: "object", properties: {} },
    async run() {
      const found = await saved();

      return (
        found.map(({ text, reason }) => `- ${text} (${reason})`).join("\n") || "No decisions yet."
      );
    },
  });

  chef.skills("../skills");
});
