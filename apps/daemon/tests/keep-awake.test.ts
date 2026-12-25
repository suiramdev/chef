/// <reference types="bun-types" />

import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ThreadSettings } from "@chef/domain";

import { KeepAwake } from "../src/power/keep-awake";
import { linuxPluggedIn } from "../src/power/system-sleep";

interface Computer {
  settings: ThreadSettings;
  runs: number;
  pluggedIn: boolean;
  unavailable: string | undefined;
  awake: number;
  errors: unknown[];
  crash: (cause: Error) => void;
  changed: PromiseWithResolvers<void>;
}

function computer(initial: ThreadSettings, intervalMs = 3_600_000) {
  const state: Computer = {
    settings: initial,
    runs: 0,
    pluggedIn: true,
    unavailable: undefined,
    awake: 0,
    errors: [],
    crash: () => {},
    changed: Promise.withResolvers<void>(),
  };

  const change = (awake: number) => {
    state.awake += awake;
    state.changed.resolve();
    state.changed = Promise.withResolvers<void>();
  };

  const keepAwake = new KeepAwake({
    system: {
      unavailable: async () => state.unavailable,
      pluggedIn: async () => state.pluggedIn,
      prevent: (ended) => {
        change(1);
        state.crash = (cause) => {
          change(-1);
          ended(cause);
        };

        return () => change(-1);
      },
    },
    settings: async () => state.settings,
    working: () => state.runs > 0,
    reportError: (cause) => state.errors.push(cause),
    intervalMs,
  });

  return { state, keepAwake };
}

test("sleep is never prevented until the setting is on, and turning it off applies during a run", async () => {
  const { state, keepAwake } = computer({});

  state.runs = 1;
  await keepAwake.refresh();

  expect(state.awake).toBe(0);

  state.settings = { keepAwake: true };
  await keepAwake.refresh();

  expect(state.awake).toBe(1);

  state.settings = { keepAwake: false };
  await keepAwake.refresh();

  expect(state.awake).toBe(0);
});

test("the computer sleeps again only once no run is working", async () => {
  const { state, keepAwake } = computer({ keepAwake: true });

  state.runs = 2;
  await Promise.all([keepAwake.refresh(), keepAwake.refresh(), keepAwake.refresh()]);

  expect(state.awake).toBe(1);

  state.runs = 1;
  await keepAwake.refresh();

  expect(state.awake).toBe(1);

  state.runs = 0;
  await keepAwake.refresh();

  expect(state.awake).toBe(0);
});

test("unplugging and plugging in take effect during a run, unless battery is allowed", async () => {
  const { state, keepAwake } = computer({ keepAwake: true }, 1);

  state.runs = 1;
  await keepAwake.refresh();

  expect(state.awake).toBe(1);

  const unplugged = state.changed.promise;

  state.pluggedIn = false;
  await unplugged;

  expect(state.awake).toBe(0);

  const plugged = state.changed.promise;

  state.pluggedIn = true;
  await plugged;

  expect(state.awake).toBe(1);

  state.pluggedIn = false;
  state.settings = { keepAwake: true, keepAwakeOnBattery: true };
  await keepAwake.refresh();
  await keepAwake.refresh();

  expect(state.awake).toBe(1);

  keepAwake.close();

  expect(state.awake).toBe(0);
});

test("a helper that stops is reported and replaced", async () => {
  const { state, keepAwake } = computer({ keepAwake: true });

  state.runs = 1;
  await keepAwake.refresh();
  state.crash(new Error("helper stopped"));

  expect(state.errors).toHaveLength(1);
  expect(state.awake).toBe(0);

  await keepAwake.refresh();

  expect(state.awake).toBe(1);

  keepAwake.close();
  await keepAwake.refresh();

  expect(state.awake).toBe(0);
});

test("a system that can't prevent sleep says why and is left alone", async () => {
  const { state, keepAwake } = computer({ keepAwake: true });

  state.unavailable = "No systemd here.";
  state.runs = 1;
  await keepAwake.open();
  await keepAwake.refresh();

  expect(keepAwake.unavailable).toBe("No systemd here.");
  expect(state.awake).toBe(0);
});

test("Linux counts as plugged in without a battery of its own or with a charger online", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "chef-power-"));
  const supply = async (name: string, files: Record<string, string>) => {
    await mkdir(path.join(directory, name), { recursive: true });

    for (const [file, value] of Object.entries(files))
      await writeFile(path.join(directory, name, file), `${value}\n`);
  };

  try {
    expect(await linuxPluggedIn(path.join(directory, "missing"))).toBe(true);

    await supply("mouse", { type: "Battery", scope: "Device" });

    expect(await linuxPluggedIn(directory)).toBe(true);

    await supply("BAT0", { type: "Battery" });
    await supply("AC", { type: "Mains", online: "0" });

    expect(await linuxPluggedIn(directory)).toBe(false);

    await supply("AC", { online: "1" });

    expect(await linuxPluggedIn(directory)).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
