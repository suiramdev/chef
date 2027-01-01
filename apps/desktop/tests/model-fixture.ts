import type { Command, Reply, SnapshotAgentAccount } from "@chef/protocol";
import { expect } from "@playwright/test";
import type { Locator, Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import {
  firstUserText,
  images,
  isResumed,
  startModelServer,
  submit,
  tagged,
  type ModelGenerationKind,
  type ModelDefinition,
  type ModelRequest,
  type ModelServer,
  type ModelReply,
  type ModelTurn,
} from "./model-server";

type Desktop = Parameters<Parameters<typeof withDesktop>[0]>[0];

export const fixtureProvider = "opencode";

export const fixtureProviderName = "OpenCode";

export const fixtureModel: ModelDefinition = {
  id: "fixture-opus",
  name: "Fixture Opus",
  reasoning: true,
};

export const fixtureModelId = `${fixtureProvider}/${fixtureModel.id}`;

export const fixtureGenerations: Record<
  ModelGenerationKind,
  (request: ModelRequest) => ModelReply
> = {
  title: () => submit({ title: "Fixture conversation", type: "fix", branch: "fixture-change" }),
  "commit-message": (request) => {
    const [status = "", ...file] = tagged(request, "files").split("\n")[0]!.split(" ");
    const draft = tagged(request, "draft");
    const history = tagged(request, "recent-commits").split("\n")[0] || "no history";

    return submit(
      {
        subject: `${draft ? `${draft}: ` : ""}${status === "untracked" ? "Add" : "Update"} ${file.join(" ")}`,
        body: `Follows ${history}`,
      },
      draft === "hold" ? { chunks: [{ hold: "commit" }] } : {},
    );
  },
  draft: (request) => {
    const instruction = tagged(request, "instruction");
    const selection = tagged(request, "selection");

    const rename = /^Rename to (.+)$/.exec(instruction)?.[1];

    return submit({
      markdown: rename
        ? selection || tagged(request, "draft")
        : selection
          ? `${selection.toUpperCase()} (${instruction})`
          : `${tagged(request, "draft")}\n\n## Acceptance criteria\n\n- [ ] ${instruction}`,
      title: rename === "blank" ? "   " : rename === "long" ? "T".repeat(121) : (rename ?? null),
    });
  },
  rephrase: (request) =>
    submit({
      prompt: `Rephrased with ${images(request).length} image(s): ${tagged(request, "prompt").replace("tidy", "clean up")}`,
    }),
  suggestion: () => submit({ prompt: "" }, { usage: { input: 0, output: 0 } }),
  judgement: () => submit({ choice: "medium" }),
};

export function fixtureReply(request: ModelRequest): ModelTurn {
  if (request.kind === "child")
    return {
      text: `Child result for ${firstUserText(request).split("\nDelegated task:\n").at(-1)}`,
    };

  return {
    chunks: [
      isResumed(request) ? "Fixture resumed " : "Fixture streamed ",
      { delayMs: 75 },
      "reply.",
    ],
  };
}

export async function startModelFixtureServer(
  options: { requireApiKey?: string } = {},
): Promise<ModelServer> {
  const server = await startModelServer({ ...options, respond: fixtureReply });

  for (const kind of ["title", "commit-message", "draft", "rephrase", "suggestion"] as const)
    server.generate(kind, fixtureGenerations[kind]);

  return server;
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

export async function chefAccount(
  window: Page,
  defaultModel: string | null = fixtureModelId,
): Promise<SnapshotAgentAccount> {
  const snapshot = await request(window, { type: "snapshot" });

  if (snapshot.type !== "snapshot") throw new Error(`Expected a snapshot: ${snapshot.type}`);
  const accountId = snapshot.snapshot.agentAccounts.find(
    (account) => account.harnessId === "chef",
  )?.id;

  if (accountId === undefined) throw new Error("Expected the seeded Chef account");

  const updated = await request(window, {
    type: "set-agent-account-default",
    agentAccountId: accountId,
    model: defaultModel,
    effort: null,
  });

  if (updated.type !== "snapshot")
    throw new Error(`Expected the default model: ${JSON.stringify(updated)}`);

  const account = updated.snapshot.agentAccounts.find((item) => item.id === accountId);

  if (!account) throw new Error("Expected the Chef account in the snapshot");

  return account;
}

const team = [
  {
    name: "Lead",
    title: "Team lead",
    avatar: "fox",
    description: "Plans the work and hands it to the other agents.",
  },
  {
    name: "Dev",
    title: "Software developer",
    avatar: "pup",
    description: "Implements features and fixes bugs across the codebase.",
  },
  {
    name: "Reviewer",
    title: "Code reviewer",
    avatar: "alien",
    description: "Reviews changes for bugs without editing them.",
  },
] as const;

export async function createTeam(window: Page): Promise<void> {
  for (const agent of team) {
    const reply = await request(window, {
      type: "create-bot",
      ...agent,
      instructions: "",
      harnessId: "chef",
      approvalMode: "auto",
      availability: { type: "everywhere" },
    });

    if (reply.type !== "bot")
      throw new Error(`Expected the agent ${agent.name}: ${JSON.stringify(reply)}`);
  }
}

export async function chooseModel(
  window: Page,
  scope: Page | Locator = window,
  modelName: string = fixtureModel.name,
  providerName: string = fixtureProviderName,
): Promise<void> {
  const harness = scope.getByRole("button", { name: /^Model: / });

  await harness.click();
  const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
  const option = picker.getByRole("option", { name: new RegExp(`^${modelName}`) });

  await picker.getByRole("combobox", { name: "Search models" }).fill(modelName);
  await option.first().click();

  await expect(harness).toHaveAccessibleName(`Model: ${providerName}, ${modelName}`);
}

export async function chooseEffort(
  window: Page,
  scope: Page | Locator,
  level: string,
): Promise<void> {
  await scope.getByRole("button", { name: /^Model: / }).click();

  const picker = window.getByRole("dialog", { name: "Choose model", exact: true });

  await picker.getByRole("button", { name: /^Effort/ }).click();
  await window.getByRole("menuitemradio", { name: level, exact: true }).click();

  await expect(picker.getByRole("button", { name: `Effort ${level}`, exact: true })).toBeVisible();

  await window.keyboard.press("Escape");

  await expect(picker).toHaveCount(0);
}

export interface ModelFixture {
  readonly server: ModelServer;
  readonly model: string;
  readonly modelName: string;
  launch(
    environment?: Record<string, string | undefined>,
  ): Promise<{ window: Page; account: SnapshotAgentAccount }>;
}

export function withModelDesktop(
  run: (desktop: Desktop, fixture: ModelFixture) => Promise<void>,
  options: {
    symlinkDataDirectory?: boolean;
    requireApiKey?: string;
    models?: readonly ModelDefinition[];
  } = {},
): Promise<void> {
  const models = options.models ?? [fixtureModel];
  const first = models[0] ?? fixtureModel;
  const model = `${fixtureProvider}/${first.id}`;

  return startModelFixtureServer({ requireApiKey: options.requireApiKey }).then((server) =>
    withDesktop(
      async (desktop) => {
        await server.installAgent(desktop.dataDirectory, models);
        await run(desktop, {
          server,
          model,
          modelName: first.name,
          launch: async (environment) => {
            const window = await desktop.launch(environment);

            return { window, account: await chefAccount(window, model) };
          },
        });
      },
      { symlinkDataDirectory: options.symlinkDataDirectory },
    ).finally(() => server.close()),
  );
}
