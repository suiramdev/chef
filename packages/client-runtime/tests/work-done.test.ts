import { expect, test } from "bun:test";

import type { PullRequest, WorkspacePullRequest } from "@chef/domain";

import { mergedMission, openPullRequestPrompt, workDoneSuggestion } from "../src/work-done";

const branches = {
  head: { repository: "bakery/shop", branch: "gift-cards" },
  base: { repository: "bakery/shop", branch: "main" },
};

const entry: WorkspacePullRequest = {
  repositoryId: "11111111-1111-4111-8111-111111111111",
  branch: "gift-cards",
  provider: "github",
  changed: true,
  result: { status: "none", ...branches },
};

test("finished work without a pull request suggests opening one, only when files changed", () => {
  expect(workDoneSuggestion(entry)).toEqual({ type: "open", branches });
  expect(workDoneSuggestion({ ...entry, changed: false })).toBeUndefined();
});

test("the message to the agent mentions the repository where its name is written", () => {
  const { text, mentions } = openPullRequestPrompt(branches, "github", {
    id: entry.repositoryId,
    name: "shop",
  });

  expect(mentions.map(({ start, end }) => text.slice(start, end))).toEqual(["@shop"]);
});

const found = (
  number: number,
  state: PullRequest["state"],
  changed = true,
): WorkspacePullRequest => ({
  ...entry,
  changed,
  result: {
    status: "found",
    pullRequest: {
      number,
      title: "Gift cards",
      body: "",
      url: `https://github.com/bakery/shop/pull/${number}`,
      state,
      baseRepository: "bakery/shop",
      baseBranch: "main",
      headBranch: "gift-cards",
      headCommit: "c0ffee",
      mergeable: "unknown",
      mergeState: "unknown",
      mergeMethods: ["squash"],
      additions: 1,
      deletions: 0,
      changedFiles: 1,
      checks: [],
      review: null,
    },
  },
});

const mergedNumbers = (...entries: ReadonlyArray<WorkspacePullRequest>) =>
  mergedMission(entries).map(({ pullRequest }) => pullRequest.number);

test("a mission counts as merged once a pull request is merged and no repository has work left", () => {
  expect(mergedNumbers(found(1, "merged"))).toEqual([1]);
  expect(mergedNumbers(found(1, "merged"), found(2, "merged"))).toEqual([1, 2]);
  expect(mergedNumbers(found(1, "merged"), found(2, "closed"))).toEqual([1]);
  expect(mergedNumbers(found(1, "merged"), { ...entry, changed: false })).toEqual([1]);

  expect(mergedNumbers()).toEqual([]);
  expect(mergedNumbers(found(1, "closed"))).toEqual([]);
  expect(mergedNumbers(found(1, "merged"), found(2, "open"))).toEqual([]);
  expect(mergedNumbers(found(1, "merged"), found(2, "draft"))).toEqual([]);
  expect(mergedNumbers(found(1, "merged"), entry)).toEqual([]);
});
