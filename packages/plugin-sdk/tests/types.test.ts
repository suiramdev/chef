import { expect, test } from "bun:test";

import { definePlugin as defineApp } from "../src/app";
import { definePlugin, type PluginApi } from "../src/daemon";

interface PotApi extends PluginApi {
  methods: { stir: (by: number) => number };
  events: { stirred: number };
}

test("one description types both sides of a plug-in", () => {
  const daemon = definePlugin<PotApi>((chef) => {
    chef.method("stir", (by) => by + 1);
    // @ts-expect-error the description has no such method
    chef.method("fry", () => 1);
    // @ts-expect-error the event carries a number
    chef.emit("stirred", "three");
  });

  const app = defineApp<PotApi>(async (chef) => {
    chef.on("stirred", (total) => total.toFixed());
    // @ts-expect-error the method takes a number
    const total: number = await chef.call("stir", "two");

    total.toFixed();
  });

  expect([typeof daemon, typeof app]).toEqual(["function", "function"]);
});
