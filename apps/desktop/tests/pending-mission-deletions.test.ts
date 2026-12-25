/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";

import {
  usePendingMissionDeletionsStore,
  withoutPendingDeletions,
} from "../src/renderer/shared/model/pending-mission-deletions";

const missionA = "11111111-1111-4111-8111-111111111111";
const missionB = "22222222-2222-4222-8222-222222222222";
const missionC = "33333333-3333-4333-8333-333333333333";
const remoteServer = "a1b2c3d4";
const remoteMission = `${remoteServer}~44444444-4444-4444-8444-444444444444`;

const snapshotWith = (missionIds: ReadonlyArray<string>) => ({
  missions: missionIds.map((id) => ({ id })),
});

afterEach(() => {
  usePendingMissionDeletionsStore.setState({ pending: new Map() });
});

test("withoutPendingDeletions keeps snapshot identity when nothing matches", () => {
  const snapshot = snapshotWith([missionA, missionB]);

  expect(withoutPendingDeletions(snapshot, new Map())).toBe(snapshot);
  expect(withoutPendingDeletions(snapshot, new Map([[missionC, Symbol()]]))).toBe(snapshot);
});

test("beginDeletion hides targeted missions until reconciled away", () => {
  const snapshot = snapshotWith([missionA, missionB, missionC]);
  const store = usePendingMissionDeletionsStore.getState();

  store.beginDeletion([missionA, missionC]);

  const hidden = withoutPendingDeletions(
    snapshot,
    usePendingMissionDeletionsStore.getState().pending,
  );

  expect(hidden).not.toBe(snapshot);
  expect(hidden.missions.map((mission) => mission.id)).toEqual([missionB]);
});

test("reconcileServer clears only deleted missions on that server", () => {
  const store = usePendingMissionDeletionsStore.getState();

  store.beginDeletion([missionA, missionB, remoteMission]);

  store.reconcileServer("local", new Set([missionB, missionC]));

  expect([...usePendingMissionDeletionsStore.getState().pending.keys()].toSorted()).toEqual(
    [missionB, remoteMission].toSorted(),
  );

  store.reconcileServer("ffffffff", new Set());

  expect([...usePendingMissionDeletionsStore.getState().pending.keys()].toSorted()).toEqual(
    [missionB, remoteMission].toSorted(),
  );

  store.reconcileServer(remoteServer, new Set());

  expect([...usePendingMissionDeletionsStore.getState().pending.keys()]).toEqual([missionB]);
});

test("revertDeletion restores only matching failed attempts and ignores stale tokens", () => {
  const store = usePendingMissionDeletionsStore.getState();
  const firstAttempt = store.beginDeletion([missionA]);
  const secondAttempt = store.beginDeletion([missionB]);

  const replacement = store.beginDeletion([missionA]);

  store.revertDeletion([missionA], firstAttempt);

  expect([...usePendingMissionDeletionsStore.getState().pending.keys()].toSorted()).toEqual(
    [missionA, missionB].toSorted(),
  );

  store.revertDeletion([missionB], secondAttempt);

  expect([...usePendingMissionDeletionsStore.getState().pending.keys()]).toEqual([missionA]);

  store.revertDeletion([missionA], replacement);

  expect(usePendingMissionDeletionsStore.getState().pending.size).toBe(0);
});
