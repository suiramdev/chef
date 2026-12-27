import { expect, test } from "bun:test";

import type { WorkspacePullRequest } from "@chef/domain";

import { openPullRequestPrompt, workDoneSuggestion } from "../src/work-done";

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
