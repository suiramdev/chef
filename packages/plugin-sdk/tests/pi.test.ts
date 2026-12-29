import { afterEach, expect, test } from "bun:test";

import type { PluginApi } from "../src/daemon";
import { connectToChef, type PiHost, piHostKey } from "../src/pi";

interface PotApi extends PluginApi {
  methods: { stir: (by: number) => { total: number }; taste: () => string };
  events: object;
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, piHostKey);
});

test("without Chef, connecting is harmless and a call says why it can't work", async () => {
  const chef = connectToChef<PotApi>("pot");

  expect(chef.inChef).toBe(false);

  await expect(chef.call("stir", 1)).rejects.toThrow('This needs the plug-in "pot" in Chef');
});

test("in Chef, a call carries JSON both ways", async () => {
  const chef = connectToChef<PotApi>("pot");
  const calls: Array<ReadonlyArray<string>> = [];
  const host: PiHost = {
    call: async (...call) => {
      calls.push(call);

      return call[1] === "stir" ? '{"total":3}' : '"salty"';
    },
  };

  Reflect.set(globalThis, piHostKey, host);

  expect(chef.inChef).toBe(true);
  expect(await chef.call("stir", 2)).toEqual({ total: 3 });
  expect(await chef.call("taste")).toBe("salty");
  expect(calls).toEqual([
    ["pot", "stir", "2"],
    ["pot", "taste", "null"],
  ]);

  // @ts-expect-error the method takes a number
  await chef.call("stir", "two");
});
