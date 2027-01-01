/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import { type DaemonEnvironment, protocolVersion } from "@chef/protocol";

import { daemonOutdated, helloOutcome } from "../src/main/hello";

const environment: DaemonEnvironment = {
  protocolVersion,
  daemonVersion: "1.2.0",
  environmentId: "environment-1",
  machine: { id: "environment-1", name: "studio", platform: "darwin" },
  capabilities: { hello: true, "engine:chef": true },
  managed: false,
  scopes: ["admin"],
};

describe("helloOutcome", () => {
  test("exposes the environment of a compatible daemon", () => {
    expect(helloOutcome(JSON.stringify({ id: "h", type: "hello", ...environment }))).toEqual({
      kind: "ready",
      environment,
    });
  });

  test("keeps a daemon from before hello usable without an environment", () => {
    expect(
      helloOutcome(
        JSON.stringify({ id: "h", type: "error", message: 'Expected "snapshot", got "hello"' }),
      ),
    ).toEqual({ kind: "ready", environment: null });
  });

  test("refuses another major even when the rest of its hello no longer decodes", () => {
    const outcome = helloOutcome(
      JSON.stringify({
        id: "h",
        type: "hello",
        protocolVersion: protocolVersion + 1,
        environment: { renamed: true },
      }),
    );

    expect(outcome.kind).toBe("incompatible");
    expect(outcome.kind === "incompatible" && outcome.message).toContain(
      `protocol ${protocolVersion + 1}`,
    );
  });

  test("rejects a reply that is neither hello nor error", () => {
    expect(() => helloOutcome(JSON.stringify({ id: "h", type: "tools", tools: [] }))).toThrow();
  });
});

describe("daemonOutdated", () => {
  test("warns only when the daemon is behind the app", () => {
    expect(daemonOutdated("1.2.0", "1.10.0")).toBe(true);
    expect(daemonOutdated("1.10.0", "1.2.0")).toBe(false);
    expect(daemonOutdated("1.2.0", "1.2.0")).toBe(false);
    expect(daemonOutdated("1.2", "1.2.0")).toBe(false);
    expect(daemonOutdated("1.2.0-beta.1", "1.2.1")).toBe(true);
  });
});
