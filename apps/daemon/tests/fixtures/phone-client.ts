import assert from "node:assert/strict";

import { type CommandScope, protocolVersion, type Response } from "@chef/protocol";
import { Effect } from "effect";

import type { Daemon, DaemonClient } from "./daemon-client";

export function reply<Type extends Response["type"]>(
  response: Response,
  type: Type,
): Extract<Response, { type: Type }> {
  const matches = (value: Response): value is Extract<Response, { type: Type }> =>
    value.type === type;

  if (!matches(response)) assert.fail(`Expected ${type}, got ${JSON.stringify(response)}`);

  return response;
}

export const greet = (client: DaemonClient, kind: "desktop" | "mobile") =>
  Effect.map(
    client.request({
      type: "hello",
      protocolVersion,
      client: { kind, version: "test" },
      accepts: ["plugins-changed"],
    }),
    (response) => reply(response, "hello"),
  );

export const pairPhone = (
  daemon: Daemon,
  owner: DaemonClient,
  address: string,
  scopes: ReadonlyArray<CommandScope>,
) =>
  Effect.gen(function* () {
    const { secret } = reply(
      yield* owner.request({ type: "start-pairing", scopes }),
      "pairing-started",
    );

    const pairing = yield* daemon.tcp(address, secret);

    yield* greet(pairing, "mobile");
    const { token } = reply(
      yield* pairing.request({ type: "pair-device", deviceName: "Phone" }),
      "device-paired",
    );

    const phone = yield* daemon.tcp(address, token);

    assert.deepEqual((yield* greet(phone, "mobile")).scopes, scopes);

    return phone;
  });
