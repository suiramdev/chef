/// <reference types="bun-types" />

import { afterAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { GenerationUsageKind } from "@chef/database";
import type { AgentAccount, Bot, CookTranscriptMessage, RunUsage } from "@chef/domain";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
  type Message,
} from "@earendil-works/pi-ai";
import { Effect } from "effect";

import { ConversationError } from "../src/conversations";
import { makeGenerate, type Generate } from "../src/conversations/Generation";
import {
  CookAssistant,
  cookAssistantAccount,
  cookAssistantDisabledMessage,
  cookAssistantRequests,
} from "../src/cook-assistant";
import { EngineTurnFailed, type EngineDriver, type GenerateInput } from "../src/engines/Engine";
import { piDriver } from "../src/engines/pi/PiDriver";
import { PiRuntime } from "../src/engines/pi/PiRuntime";
import { SecretStore } from "../src/secrets";

const dataDirectory = await mkdtemp(join(tmpdir(), "chef-cook-assistant-"));

afterAll(() => rm(dataDirectory, { recursive: true, force: true }));

// SAFETY: Pi answers through the faux provider only; it needs no credentials, so neither credential store is read.
const faux = fauxProvider({ provider: "faux", models: [{ id: "m1", name: "Faux One" }] });

const runtime = new PiRuntime({
  dataDirectory,
  database: {
    piCredential: async () => null,
    piCredentialTypes: async () => [],
    savePiCredential: async () => false,
    deletePiCredential: async () => undefined,
  },
  secrets: new SecretStore({
    directory: dataDirectory,
    backend: "file",
    hasSealedSecrets: async () => false,
  }),
  nativeProviders: [faux.provider],
});

const report: RunUsage = {
  complete: true,
  costUsd: 0.01,
  durationMs: 1,
  apiDurationMs: null,
  models: [],
};

const account = (enabled = true): AgentAccount => ({
  id: randomUUID(),
  harnessId: "pi",
  name: "Pi",
  enabled,
});

const bot = (fields: Pick<Bot, "harnessId" | "agentAccountId">): Bot => ({
  id: randomUUID(),
  name: "Dev",
  title: "Developer",
  description: "",
  instructions: "You build things.",
  image: null,
  model: null,
  effort: null,
  approvalMode: "ask",
  skills: [],
  mcpServers: [],
  availability: { type: "everywhere" },
  position: 0,
  createdAt: new Date(0).toISOString(),
  archivedAt: null,
  ...fields,
});

const projectId = randomUUID();

// SAFETY: "pi" runs the turn through the real Pi driver on the faux provider; a function fakes the engine so a test can script any structured output.
function setup(
  reply: ((input: GenerateInput) => Effect.Effect<unknown, EngineTurnFailed>) | "pi",
  {
    accounts = [account()],
    bots = [],
    timeout = cookAssistantRequests.timeout,
    projects = [{ id: projectId, name: "Chef", archivedAt: null }],
  }: {
    accounts?: AgentAccount[];
    bots?: Bot[];
    timeout?: number;
    projects?: { id: string; name: string; archivedAt: string | null }[];
  } = {},
) {
  const prompts: GenerateInput[] = [];
  const resolved: string[] = [];
  const recorded: [GenerationUsageKind, RunUsage][] = [];

  const database = {
    snapshot: async () => ({
      agentAccounts: accounts,
      bots,
      defaultBotId: bots[0]?.id ?? null,
      projects,
    }),
    recordGenerationUsage: async (kind: GenerationUsageKind, usage: RunUsage) => {
      recorded.push([kind, usage]);
    },
  };

  const resolver = {
    resolve: async (id: string) => {
      resolved.push(id);
      const found = accounts.find((item) => item.id === id);

      if (!found) throw new Error("Unknown account.");

      return {
        account: found,
        pi: runtime.account(found.id),
        environment: {},
        // SAFETY: always name the faux model, so a provider key in the developer's environment is never picked.
        defaultModel: "faux/m1",
        defaultEffort: null,
        titleModel: null,
      };
    },
  };

  const fake = (scripted: (input: GenerateInput) => Effect.Effect<unknown, EngineTurnFailed>) => {
    const driver: EngineDriver = {
      ...piDriver,
      displayName: "Fake engine",
      openSession: () => Effect.die("The cook assistant never opens a session."),
      generate: (input) => {
        prompts.push(input);

        return input.progress({ type: "usage.reported", report, sessionId: "session" }).pipe(
          Effect.mapError((cause) => new EngineTurnFailed({ cause })),
          Effect.andThen(scripted(input)),
          Effect.map((structuredOutput) => ({ structuredOutput, usage: report, sessionId: null })),
        );
      },
    };

    return makeGenerate(database, { get: () => Effect.succeed(driver) });
  };

  const generate: Generate = reply === "pi" ? makeGenerate(database) : fake(reply);

  const assistant = new CookAssistant(database, dataDirectory, resolver, generate, {
    ...cookAssistantRequests,
    timeout,
  });

  return { assistant, prompts, resolved, recorded };
}

const turn = (transcript: CookTranscriptMessage[], requestId: string = randomUUID()) => ({
  type: "cook-assistant-turn" as const,
  requestId,
  transcript,
});

const opening: CookTranscriptMessage[] = [{ role: "user", text: "I need a release manager." }];

const proposedSheet = {
  name: "Rel",
  title: "Release Manager",
  description: "Prepares and ships releases.",
  instructions: "You are a release manager. Draft changelogs and tag releases.",
  harnessId: "pi",
  approvalMode: "ask",
  availability: { type: "selected-projects", projectIds: [projectId] },
};

type ModelReply = {
  type: string;
  question: string | null;
  sheet: Record<string, string | { type: string; projectIds: ReadonlyArray<string> }> | null;
};

const answering = (structuredOutput: ModelReply | null) => () => Effect.succeed(structuredOutput);

describe("cook assistant turns", () => {
  test("returns one question and records usage as cook-assistant", async () => {
    const { assistant, prompts, recorded } = setup(
      answering({ type: "question", question: "  Which projects does it ship? ", sheet: null }),
    );

    expect(await assistant.turn(turn(opening))).toEqual({
      type: "question",
      question: "Which projects does it ship?",
    });

    expect(prompts[0]?.prompt).toContain("I need a release manager.");
    expect(prompts[0]?.prompt).toContain("You have asked 0.");
    expect(recorded).toEqual([["cook-assistant", report]]);
  });

  test("returns a complete sheet validated against the bot fields", async () => {
    const { assistant } = setup(answering({ type: "sheet", question: null, sheet: proposedSheet }));

    const result = await assistant.turn(turn(opening));

    expect(result).toEqual({
      type: "sheet",
      sheet: {
        name: "Rel",
        title: "Release Manager",
        description: "Prepares and ships releases.",
        instructions: "You are a release manager. Draft changelogs and tag releases.",
        image: null,
        harnessId: "pi",
        agentAccountId: expect.any(String),
        model: null,
        effort: null,
        approvalMode: "ask",
        skills: [],
        mcpServers: [],
        availability: { type: "selected-projects", projectIds: [projectId] },
      },
    });
  });

  test("offers no empty enum when there are no projects", async () => {
    const { assistant, prompts } = setup(
      answering({
        type: "sheet",
        question: null,
        sheet: { ...proposedSheet, availability: { type: "everywhere", projectIds: [] } },
      }),
      { projects: [] },
    );

    const result = await assistant.turn(turn(opening));

    expect(JSON.stringify(prompts[0]?.schema)).not.toContain('"enum":[]');
    expect(result).toMatchObject({
      type: "sheet",
      sheet: { availability: { type: "everywhere" } },
    });
  });

  for (const [label, sheet] of [
    ["an empty title", { ...proposedSheet, title: " " }],
    ["an over-long name", { ...proposedSheet, name: "x".repeat(65) }],
    [
      "an unknown project",
      { ...proposedSheet, availability: { type: "selected-projects", projectIds: [randomUUID()] } },
    ],
    ["a harness Chef can't run", { ...proposedSheet, harnessId: "codex" }],
  ] as const)
    test(`rejects a sheet with ${label}`, async () => {
      const { assistant } = setup(answering({ type: "sheet", question: null, sheet }));

      expect(await assistant.turn(turn(opening)).catch((cause) => cause)).toEqual(
        new ConversationError("The AI returned an incomplete cook sheet. Try again."),
      );
    });

  test(`forces a sheet once the assistant asked its last question`, async () => {
    const transcript: CookTranscriptMessage[] = [
      ...opening,
      ...Array.from({ length: 8 }, (_, index): CookTranscriptMessage[] => [
        { role: "assistant", text: `Question ${index + 1}?` },
        { role: "user", text: `Answer ${index + 1}.` },
      ]).flat(),
    ];

    const asking = setup(answering({ type: "question", question: "One more?", sheet: null }));

    expect(await asking.assistant.turn(turn(transcript)).catch((cause) => cause)).toEqual(
      new ConversationError("The AI returned an unexpected result. Try again."),
    );

    const input = asking.prompts[0];

    expect(input?.prompt).toContain("You have used every question: return the complete sheet now");
    expect(input?.schema).toMatchObject({ properties: { type: { enum: ["sheet"] } } });

    const filling = setup(answering({ type: "sheet", question: null, sheet: proposedSheet }));

    expect((await filling.assistant.turn(turn(transcript))).type).toBe("sheet");
  });

  test("cancelling a turn interrupts the engine and rejects with Stopped", async () => {
    const started = Promise.withResolvers<void>();
    let interrupted = false;
    const { assistant } = setup(() =>
      Effect.sync(() => started.resolve()).pipe(
        Effect.andThen(Effect.never),
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            interrupted = true;
          }),
        ),
      ),
    );

    const requestId = randomUUID();
    const pending = assistant.turn(turn(opening, requestId)).catch((cause) => cause);

    await started.promise;
    assistant.cancel(requestId);

    expect(await pending).toEqual(new ConversationError("Stopped."));
    expect(interrupted).toBe(true);
  });

  test("a slow turn times out with its own message", async () => {
    const { assistant } = setup(() => Effect.never, { timeout: 1 });

    expect(await assistant.turn(turn(opening)).catch((cause) => cause)).toEqual(
      new ConversationError(cookAssistantRequests.messages.timedOut),
    );
  });

  for (const [label, accounts] of [
    ["only a disabled Pi account", [account(false)]],
    ["no account at all", []],
  ] as const)
    test(`is disabled with ${label}`, async () => {
      const { assistant, prompts, resolved } = setup(answering(null), { accounts: [...accounts] });

      expect(await assistant.turn(turn(opening))).toEqual({
        type: "disabled",
        message: cookAssistantDisabledMessage,
      });

      expect(prompts).toEqual([]);
      expect(resolved).toEqual([]);
    });
});

describe("cook assistant engine choice", () => {
  const pick = (accounts: AgentAccount[], bots: Bot[] = []) =>
    cookAssistantAccount({ agentAccounts: accounts, bots, defaultBotId: bots[0]?.id ?? null })
      ?.id ?? null;

  test("falls back to the Pi account without a default bot, for a harness-only bot and for a bot whose account is gone", () => {
    const pi = account();

    expect(pick([pi])).toBe(pi.id);
    expect(pick([pi], [bot({ harnessId: "pi", agentAccountId: null })])).toBe(pi.id);
    expect(pick([pi], [bot({ harnessId: "pi", agentAccountId: randomUUID() })])).toBe(pi.id);
  });

  test("picks nothing while the Pi account is off, even for a bot on it", () => {
    const off = account(false);

    expect(pick([off], [bot({ harnessId: "pi", agentAccountId: off.id })])).toBeNull();
  });

  test("a turn runs through Pi on the fallback account and records its usage", async () => {
    const pi = account();
    const seen: Message[][] = [];

    faux.setResponses([
      (context) => {
        seen.push(structuredClone(context.messages));

        return fauxAssistantMessage(
          [
            fauxToolCall("submit_result", {
              type: "question",
              question: "Which repositories does it release?",
              sheet: null,
            }),
          ],
          { stopReason: "toolUse" },
        );
      },
    ]);

    const { assistant, resolved, recorded } = setup("pi", {
      accounts: [pi],
      bots: [bot({ harnessId: "pi", agentAccountId: randomUUID() })],
    });

    expect(await assistant.turn(turn(opening))).toEqual({
      type: "question",
      question: "Which repositories does it release?",
    });

    expect(resolved).toEqual([pi.id]);
    expect(JSON.stringify(seen[0])).toContain("I need a release manager.");
    expect(recorded.length).toBeGreaterThan(0);
    expect(recorded.every(([kind]) => kind === "cook-assistant")).toBe(true);
  });
});
