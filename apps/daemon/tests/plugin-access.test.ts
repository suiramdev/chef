/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import {
  type ConnectionAccess,
  connectionAccess,
  pluginCallAllowed,
  pushAllowed,
} from "../src/remote/access";

const event = { type: "plugin-event", plugin: "pot", event: "stirred", data: "1" } as const;

test("only the server's owner reaches plug-in methods and events, whatever its scopes", () => {
  const device = connectionAccess({ kind: "device", deviceId: "phone", scopes: ["read"] }, null);
  const owner: ConnectionAccess = {
    ...connectionAccess({ kind: "token", scopes: ["admin"] }, null),
    client: { kind: "desktop", version: "test" },
    accepts: new Set(["plugin-event"]),
  };

  const member: ConnectionAccess = { ...owner, owner: false };

  expect(pluginCallAllowed(device, "read")).toBe(true);
  expect(pluginCallAllowed(device, "admin")).toBe(false);
  expect(pluginCallAllowed(owner, "admin")).toBe(true);
  expect(pushAllowed(owner, event)).toBe(true);
  expect(pushAllowed({ ...owner, accepts: undefined }, event)).toBe(false);

  expect(pluginCallAllowed(member, "read")).toBe(false);
  expect(pushAllowed(member, event)).toBe(false);
  expect(
    pluginCallAllowed(connectionAccess({ kind: "pairing", pairingId: "p" }, null), "read"),
  ).toBe(false);
});
