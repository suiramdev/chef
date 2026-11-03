/// <reference types="bun-types" />

import { afterAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { GenerationUsageKind } from "@chef/database";
import type { AgentAccount, Bot, CookTranscriptMessage, RunUsage } from "@chef/domain";
import { Effect } from "effect";

import {
  CookAssistant,
  cookAssistantAccount,
  cookAssistantDisabledMessage,
  cookAssistantRequests,
} from "../src/cook-assistant";
import { claudeCodeDriver } from "../src/engines/claude/ClaudeCodeDriver";
import { EngineTurnFailed, type EngineDriver, type GenerateInput } from "../src/engines/Engine";
import { ThreadError } from "../src/threads";
import { makeGenerate } from "../src/threads/Generation";

const dataDirectory = await mkdtemp(join(tmpdir(), "chef-cook-assistant-"));

afterAll(() => rm(dataDirectory, { recursive: true, force: true }));

const report: RunUsage = {
  complete: true,
  costUsd: 0.01,
  durationMs: 1,
  apiDurationMs: null,
  models: [],
};

const account = (harnessId: AgentAccount["harnessId"], enabled = true): AgentAccount => ({
  id: randomUUID(),
  harnessId,
  name: harnessId,
  enabled,
  configDirectory: null,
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

function setup(
  reply: (input: GenerateInput) => Effect.Effect<unknown, EngineTurnFailed>,
  {
    accounts = [account("claude")],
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

  const driver: EngineDriver = {
    kind: "claude-code",
    displayName: "Fake engine",
    capabilities: claudeCodeDriver.capabilities,
    accounts: claudeCodeDriver.accounts,
    openSession: () => Effect.die("The cook assistant never opens a session."),
    generate: (input) => {
      prompts.push(input);

      return input.progress({ type: "usage.reported", report, sessionId: "session" }).pipe(
        Effect.mapError((cause) => new EngineTurnFailed({ cause })),
        Effect.andThen(reply(input)),
        Effect.map((structuredOutput) => ({ structuredOutput, usage: report, sessionId: null })),
      );
    },
  };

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
        executable: found.harnessId,
        environment: {},
        launchArguments: [],
        autoCompactWindow: null,
        defaultModel: null,
        defaultEffort: null,
        titleModel: null,
      };
    },
  };

  const assistant = new CookAssistant(
    database,
    dataDirectory,
    resolver,
    makeGenerate(database, { get: () => Effect.succeed(driver) }),
    { ...cookAssistantRequests, timeout },
  );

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
  harnessId: "claude",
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
        harnessId: "claude",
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
    ["a harness without an account", { ...proposedSheet, harnessId: "codex" }],
  ] as const)
    test(`rejects a sheet with ${label}`, async () => {
      const { assistant } = setup(answering({ type: "sheet", question: null, sheet }));

      expect(await assistant.turn(turn(opening)).catch((cause) => cause)).toEqual(
        new ThreadError("The AI returned an incomplete cook sheet. Try again."),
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
      new ThreadError("The AI returned an unexpected result. Try again."),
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

    expect(await pending).toEqual(new ThreadError("Stopped."));
    expect(interrupted).toBe(true);
  });

  test("a slow turn times out with its own message", async () => {
    const { assistant } = setup(() => Effect.never, { timeout: 1 });

    expect(await assistant.turn(turn(opening)).catch((cause) => cause)).toEqual(
      new ThreadError(cookAssistantRequests.messages.timedOut),
    );
  });

  test("is disabled without an enabled structured-output account", async () => {
    const { assistant, prompts } = setup(answering(null), {
      accounts: [account("pi"), account("claude", false)],
    });

    expect(await assistant.turn(turn(opening))).toEqual({
      type: "disabled",
      message: cookAssistantDisabledMessage,
    });

    expect(prompts).toEqual([]);
  });
});

describe("cook assistant engine choice", () => {
  const pick = (accounts: AgentAccount[], bots: Bot[] = []) =>
    cookAssistantAccount({ agentAccounts: accounts, bots, defaultBotId: bots[0]?.id ?? null })
      ?.harnessId ?? null;

  test("prefers the default bot's account, then its harness", () => {
    const claude = account("claude");
    const codex = account("codex");
    const opencode = account("opencode");

    expect(
      pick(
        [claude, codex, opencode],
        [bot({ harnessId: "opencode", agentAccountId: opencode.id })],
      ),
    ).toBe("opencode");

    expect(pick([claude, codex], [bot({ harnessId: "codex", agentAccountId: null })])).toBe(
      "codex",
    );
  });

  test("falls back in claude, codex, opencode order when the default bot can't generate", () => {
    const pi = account("pi");
    const fallback = [bot({ harnessId: "pi", agentAccountId: pi.id })];

    expect(pick([pi, account("opencode"), account("codex"), account("claude")], fallback)).toBe(
      "claude",
    );

    expect(pick([pi, account("opencode"), account("codex")], fallback)).toBe("codex");
    expect(pick([pi, account("opencode")], fallback)).toBe("opencode");
    expect(pick([account("claude", false), account("opencode")])).toBe("opencode");
    expect(pick([pi])).toBeNull();
  });

  test("a turn runs on the chosen account", async () => {
    const codex = account("codex");
    const { assistant, resolved } = setup(
      answering({ type: "question", question: "Name?", sheet: null }),
      {
        accounts: [account("claude"), codex],
        bots: [bot({ harnessId: "codex", agentAccountId: codex.id })],
      },
    );

    await assistant.turn(turn(opening));

    expect(resolved).toEqual([codex.id]);
  });
});
