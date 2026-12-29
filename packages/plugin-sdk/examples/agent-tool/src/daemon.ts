import { definePlugin } from "@usechef/plugin-sdk/daemon";

import type { Decision, DecisionsApi } from "./api";

export default definePlugin<DecisionsApi>((chef) => {
  const saved = async () => (await chef.storage.get<ReadonlyArray<Decision>>("decisions")) ?? [];

  let last: Promise<unknown> = Promise.resolve();

  chef.method("list", saved, { access: "read" });

  chef.method(
    "record",
    ({ text, reason }) => {
      if (typeof text !== "string" || text.trim() === "")
        throw new Error("Say what was decided, in one sentence.");

      const decision = { text, reason: String(reason ?? ""), at: new Date().toISOString() };

      const recorded = last.then(async () => {
        const decisions = [...(await saved()), decision];

        await chef.storage.set("decisions", decisions);
        chef.emit("recorded", decision);

        return decisions.length;
      });

      last = recorded.catch(() => undefined);

      return recorded;
    },
    { access: "operate" },
  );
});
