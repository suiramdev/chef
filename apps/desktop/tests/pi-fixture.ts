import type { Command, Reply, SnapshotAgentAccount } from "@chef/protocol";
import { expect } from "@playwright/test";
import type { Locator, Page } from "playwright";

import { withDesktop } from "./desktop-fixture";
import {
  firstUserText,
  images,
  isResumed,
  startPiModelServer,
  submit,
  tagged,
  type PiGenerationKind,
  type PiModelDefinition,
  type PiModelRequest,
  type PiModelServer,
  type PiReply,
  type PiTurn,
} from "./pi-model-server";

type Desktop = Parameters<Parameters<typeof withDesktop>[0]>[0];

export const piFixtureProvider = "fixture";

export const piFixtureProviderName = "Fixture Lab";

export const piFixtureModel: PiModelDefinition = {
  id: "fixture-opus",
  name: "Fixture Opus",
  reasoning: true,
};

export const piFixtureModelId = `${piFixtureProvider}/${piFixtureModel.id}`;

export const fixtureGenerations: Record<PiGenerationKind, (request: PiModelRequest) => PiReply> = {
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
};

export function fixtureReply(request: PiModelRequest): PiTurn {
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

export async function startPiFixtureServer(
  options: { requireApiKey?: string } = {},
): Promise<PiModelServer> {
  const server = await startPiModelServer({ ...options, respond: fixtureReply });

  for (const kind of ["title", "commit-message", "draft", "rephrase"] as const)
    server.generate(kind, fixtureGenerations[kind]);

  return server;
}

export async function writeFixtureModels(
  server: PiModelServer,
  dataDirectory: string,
  models: readonly PiModelDefinition[] = [piFixtureModel],
): Promise<void> {
  await server.writeModelsJson(dataDirectory, {
    provider: piFixtureProvider,
    name: piFixtureProviderName,
    apiKey: "sk-fixture",
    models,
  });
}

async function request(window: Page, command: Command): Promise<Reply> {
  return window.evaluate((value) => globalThis.window.chef.request(value), command);
}

export async function piAccount(
  window: Page,
  defaultModel: string | null = piFixtureModelId,
): Promise<SnapshotAgentAccount> {
  const snapshot = await request(window, { type: "snapshot" });

  if (snapshot.type !== "snapshot") throw new Error(`Expected a snapshot: ${snapshot.type}`);
  const accountId = snapshot.snapshot.agentAccounts.find(
    (account) => account.harnessId === "pi",
  )?.id;

  if (accountId === undefined) throw new Error("Expected the seeded Pi account");

  const updated = await request(window, {
    type: "set-agent-account-default",
    agentAccountId: accountId,
    model: defaultModel,
    effort: null,
  });

  if (updated.type !== "snapshot")
    throw new Error(`Expected Pi's default model: ${JSON.stringify(updated)}`);

  const account = updated.snapshot.agentAccounts.find((item) => item.id === accountId);

  if (!account) throw new Error("Expected the Pi account in the snapshot");

  return account;
}

export async function choosePi(
  window: Page,
  scope: Page | Locator = window,
  modelName: string = piFixtureModel.name,
  providerName: string = piFixtureProviderName,
): Promise<void> {
  const harness = scope.getByRole("button", { name: /^Model: / });

  await harness.click();
  const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
  const option = picker.getByRole("option", { name: new RegExp(`^${modelName}`) });
  const provider = picker.getByRole("button", { name: new RegExp(`^${providerName}`) });

  await expect(option.or(provider).first()).toBeVisible();

  if (!(await option.isVisible())) await provider.click();
  await option.click();

  await expect(harness).toHaveAccessibleName(`Model: ${providerName}, ${modelName}`);
}

// SAFETY: the model picker's detail pane owns reasoning; level is the slider's visible stop label, or "Auto" for the switch.
export async function chooseReasoning(
  window: Page,
  scope: Page | Locator,
  level: string,
): Promise<void> {
  await scope.getByRole("button", { name: /^Model: / }).click();

  const picker = window.getByRole("dialog", { name: "Choose model", exact: true });
  const details = window.getByRole("dialog", { name: "Model details", exact: true });

  if (level === "Auto") {
    await details.getByRole("switch", { name: "Auto", exact: true }).click();
  } else {
    const slider = details.getByRole("slider");

    await slider.focus();
    await slider.press("Home");

    for (let step = 0; step < 8; step += 1) {
      if ((await slider.getAttribute("aria-valuetext")) === level) break;
      await slider.press("ArrowRight");
    }

    await expect(slider).toHaveAttribute("aria-valuetext", level);
  }

  await window.keyboard.press("Escape");

  await expect(picker).toHaveCount(0);
}

export interface PiFixture {
  readonly server: PiModelServer;
  readonly model: string;
  readonly modelName: string;
  launch(
    environment?: Record<string, string | undefined>,
  ): Promise<{ window: Page; account: SnapshotAgentAccount }>;
}

export function withPiDesktop(
  run: (desktop: Desktop, pi: PiFixture) => Promise<void>,
  options: {
    symlinkDataDirectory?: boolean;
    requireApiKey?: string;
    models?: readonly PiModelDefinition[];
  } = {},
): Promise<void> {
  const models = options.models ?? [piFixtureModel];
  const first = models[0] ?? piFixtureModel;
  const model = `${piFixtureProvider}/${first.id}`;

  return startPiFixtureServer({ requireApiKey: options.requireApiKey }).then((server) =>
    withDesktop(
      async (desktop) => {
        await writeFixtureModels(server, desktop.dataDirectory, models);
        await run(desktop, {
          server,
          model,
          modelName: first.name,
          launch: async (environment) => {
            const window = await desktop.launch(environment);

            return { window, account: await piAccount(window, model) };
          },
        });
      },
      { symlinkDataDirectory: options.symlinkDataDirectory },
    ).finally(() => server.close()),
  );
}
