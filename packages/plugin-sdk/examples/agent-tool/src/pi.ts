import { fileURLToPath } from "node:url";

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { connectToChef } from "@usechef/plugin-sdk/pi";
import { Type } from "typebox";

import type { DecisionsApi } from "./api";

const skills = fileURLToPath(new URL("../skills", import.meta.url));

const text = (value: string) => ({
  content: [{ type: "text" as const, text: value }],
  details: undefined,
});

export default function decisions(pi: ExtensionAPI) {
  const chef = connectToChef<DecisionsApi>("decisions");

  pi.on("resources_discover", () => ({ skillPaths: [skills] }));

  pi.registerTool({
    name: "record_decision",
    label: "Record a decision",
    description: "Record a decision the user made, so later missions follow it.",
    parameters: Type.Object({
      text: Type.String({ description: "What was decided, in one sentence" }),
      reason: Type.String({ description: "Why" }),
    }),
    async execute(_id, decision) {
      const count = await chef.call("record", decision);

      return text(`Recorded "${decision.text}". There are ${count} decisions.`);
    },
  });

  pi.registerTool({
    name: "list_decisions",
    label: "List decisions",
    description: "List the decisions the user made in earlier missions.",
    parameters: Type.Object({}),
    async execute() {
      const found = await chef.call("list");

      return text(
        found.map((item) => `- ${item.text} (${item.reason})`).join("\n") || "No decisions yet.",
      );
    },
  });
}
