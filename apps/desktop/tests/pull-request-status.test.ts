/// <reference types="bun-types" />

import { expect, test } from "bun:test";

import type { PullRequest, WorkspacePullRequest } from "@chef/domain";

const missionId = "00000000-0000-4000-8000-000000000001";
const repositoryId = "00000000-0000-4000-8000-000000000002";
const workspaces = `${repositoryId}:feature`;

const openPullRequest: PullRequest = {
  number: 12,
  title: "Fixture change 12",
  body: "",
  url: "https://github.com/octo/engine/pull/12",
  state: "open",
  baseRepository: "octo/engine",
  baseBranch: "trunk",
  headBranch: "feature",
  headCommit: "c0ffee12",
  mergeable: "mergeable",
  mergeState: "clean",
  mergeMethods: ["squash"],
  additions: 12,
  deletions: 3,
  changedFiles: 2,
  checks: [],
};

const found: WorkspacePullRequest = {
  repositoryId,
  provider: "github",
  branch: "feature",
  changed: true,
  result: { status: "found", pullRequest: openPullRequest },
};

type Reply = (command: { type: string }) => Promise<object>;

let reply: Reply = () => Promise.reject(new Error("No reply configured"));

// SAFETY: only the preload bridge is replaced; the store, the protocol decoding and the renderer API run as shipped.
Object.assign(globalThis, {
  window: {
    chef: {
      request: (command: { type: string }) => reply(command),
      onConnectionChange: () => () => undefined,
    },
  },
});

const { usePullRequestStore } = await import("../src/renderer/shared/model/pull-requests");

async function loaded() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const load = usePullRequestStore.getState().missions[missionId];

    if (load && !load.loading) return load;
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  }

  throw new Error("The pull request lookup never settled");
}

test("a refresh that fails keeps the pull request status already shown", async () => {
  reply = async (command) => ({
    id: "reply-1",
    type: command.type,
    missionId,
    pullRequests: [found],
  });

  usePullRequestStore.getState().load(missionId, workspaces);

  expect((await loaded()).pullRequests).toEqual([found]);

  reply = () => Promise.reject(new Error("The local service isn't responding"));
  usePullRequestStore.getState().load(missionId, workspaces, 0);

  const afterFailure = await loaded();

  expect(afterFailure.error).toBe("The local service isn't responding");
  expect(afterFailure.pullRequests).toEqual([found]);
});

test("a refresh for other branches doesn't show the previous branches' pull requests", async () => {
  reply = () => Promise.reject(new Error("The local service isn't responding"));
  usePullRequestStore.getState().load(missionId, `${repositoryId}:other`, 0);

  const afterFailure = await loaded();

  expect(afterFailure.error).toBe("The local service isn't responding");
  expect(afterFailure.pullRequests).toBeUndefined();
});
