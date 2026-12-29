import { EnvironmentConnection } from "@chef/client-runtime/connection";
import { openPairing, pairingTarget } from "@chef/client-runtime/pairing";
import type { Command, Push, Reply } from "@chef/protocol";
import { expect } from "@playwright/test";
import type { Page } from "playwright";

export type Phone = {
  readonly pushes: ReadonlyArray<Push>;
  request(command: Command): Promise<Reply>;
  stop(): void;
};

const client = { kind: "mobile", version: "test" } as const;

export async function pairPhone(window: Page): Promise<Phone> {
  const request = (command: Command): Promise<Reply> =>
    window.evaluate((value) => globalThis.window.chef.request(value), command);

  const enabled = await request({ type: "enable-remote-listener", host: "127.0.0.1", port: 0 });

  if (enabled.type !== "remote-listener") throw new Error(JSON.stringify(enabled));
  const started = await request({ type: "start-pairing", scopes: ["read", "admin"] });

  if (started.type !== "pairing-started") throw new Error(JSON.stringify(started));
  const target = pairingTarget(enabled.listener.url ?? "", started.secret);

  if (!target) throw new Error("Expected a pairing code");
  const session = await openPairing(target, { client });
  const { route } = await session.pair({ deviceName: "Phone" });
  const pushes: Push[] = [];
  let state = "idle";

  const connection = new EnvironmentConnection({
    route,
    client,
    accepts: ["plugins-changed"],
    onState: (next) => {
      state = next;
    },
    onPush: (push) => void pushes.push(push),
  });

  connection.start();

  await expect.poll(() => state).toBe("connected");

  return {
    pushes,
    request: (command) => connection.request(command),
    stop: () => connection.stop(),
  };
}
