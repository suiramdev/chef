import { expect, test } from "bun:test";

import type { ChefOperations, OperationName } from "@usechef/plugin-sdk/daemon";

import { changedInput, checkInput } from "../src/plugins/operations";

const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";

const inputs: { readonly [Name in OperationName]: ChefOperations[Name]["input"] } = {
  "mission.start": {
    startedBy: { type: "user" },
    projectId: id,
    agentAccountId: id,
    model: null,
    effort: null,
    approvalMode: "ask",
    mode: "worktree",
    prompt: "Cook",
    context: { mentions: [], attachmentIds: [] },
  },
  "mission.archive": { missionId: id },
  "message.send": {
    to: { type: "mission", missionId: id },
    sentBy: { type: "user" },
    text: "Cook",
  },
  "changes.commit": {
    missionId: id,
    repositoryId: id,
    message: "Cook",
    amend: false,
    push: false,
  },
  "pull-request.open": {
    from: "branch",
    repository: { provider: "github", hostname: "github.com", repository: "acme/app" },
    base: "main",
    head: "feature",
    title: "Cook",
    body: "",
    draft: false,
    reviewers: [],
    assignees: [],
    labels: [],
    milestone: null,
  },
};

const fromMission: ChefOperations["pull-request.open"]["input"] = {
  from: "mission",
  missionId: id,
  repositoryId: id,
  title: "Cook",
  body: "",
};

test("an input built from the stable fields alone passes Chef's own checks", () => {
  expect(checkInput("mission.start", inputs["mission.start"])).toMatchObject({ prompt: "Cook" });
  expect(checkInput("mission.archive", inputs["mission.archive"])).toEqual({ missionId: id });
  expect(checkInput("message.send", inputs["message.send"])).toEqual({ text: "Cook" });
  expect(checkInput("changes.commit", inputs["changes.commit"])).toMatchObject({ amend: false });
  expect(checkInput("pull-request.open", inputs["pull-request.open"])).toMatchObject({
    from: "branch",
  });

  expect(checkInput("pull-request.open", fromMission)).toMatchObject({ from: "mission" });
  expect(() => checkInput("message.send", { ...inputs["message.send"], text: " " })).toThrow();
});

test("an override can't change who asked, nor what a message, a commit or a pull request is for", () => {
  const message = inputs["message.send"];

  expect(
    changedInput(
      "message.send",
      { text: "Bake", to: { type: "agent", agentId: other }, sentBy: null },
      message,
    ),
  ).toEqual({ ...message, text: "Bake" });

  expect(
    changedInput(
      "changes.commit",
      { ...inputs["changes.commit"], repositoryId: other, push: true },
      inputs["changes.commit"],
    ),
  ).toEqual({ ...inputs["changes.commit"], push: true });

  expect(changedInput("pull-request.open", inputs["pull-request.open"], fromMission)).toMatchObject(
    { from: "mission", missionId: id, repositoryId: id },
  );

  expect(changedInput("mission.archive", { missionId: other }, inputs["mission.archive"])).toEqual({
    missionId: other,
  });
});
