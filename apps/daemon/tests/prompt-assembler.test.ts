/// <reference types="bun-types" />

import { afterEach, beforeEach, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  type ConversationEvent,
  defaultThreadLayout,
  type MessageContext,
  type Project,
  type Thread,
} from "@chef/domain";

import { PromptAssembler, type PromptDatabase } from "../src/conversations/PromptAssembler";
import type { LocatedSkill } from "../src/prompt-context";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

let directory: string;

beforeEach(async () => {
  directory = await realpath(await mkdtemp(path.join(tmpdir(), "chef-prompts-")));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function thread(name: string, workspaces: Thread["workspaces"] = []): Thread {
  return {
    id: randomUUID(),
    projectId: randomUUID(),
    harnessId: null,
    agentAccountId: null,
    model: null,
    effort: null,
    fastMode: false,
    approvalMode: "ask",
    planMode: false,
    name,
    mode: "checkout",
    workspaces,
    layout: defaultThreadLayout,
    lastActivityAt: new Date(0).toISOString(),
    lastReadAt: null,
    archivedAt: null,
  };
}

function conversation(threadId: string, runId: string) {
  const events: ConversationEvent[] = [];
  const identity = () => ({
    threadId,
    runId,
    sequence: events.length + 1,
    createdAt: new Date(0).toISOString(),
  });

  return {
    events,
    message(role: "user" | "assistant", ...texts: string[]) {
      const messageId = randomUUID();

      events.push({ ...identity(), type: "message-start", messageId, role });

      for (const text of texts)
        events.push({ ...identity(), type: "message-delta", messageId, text });
    },
    child(childRunId: string) {
      events.push({
        ...identity(),
        runId: childRunId,
        type: "run-started",
        parentRunId: runId,
        task: "look around",
        tools: [],
      });
    },
  };
}

function fakeDatabase(
  replays: ReadonlyMap<string, readonly ConversationEvent[]>,
  threads: readonly Thread[] = [],
): PromptDatabase {
  return {
    conversationReplay: async (threadId, after) => {
      const events = replays.get(threadId) ?? [];
      const page = events.slice(after, after + 2);

      return { events: page, cursor: after + page.length, watermark: events.length };
    },
    threadConversations: async (threadId) => [threadId],
    snapshot: async () => ({ threads }),
  };
}

test("the transcript pages through the replay, skips delegated runs and keeps the latest text", async () => {
  const subject = thread("Bake bread");
  const runId = randomUUID();
  const childRunId = randomUUID();
  const replay = conversation(subject.id, runId);

  replay.message("user", "How long ", "should it rise?");
  replay.message("assistant", "   ");
  replay.child(childRunId);

  const delegated = conversation(subject.id, childRunId);

  delegated.message("assistant", "Delegated notes.");
  replay.events.push(...delegated.events);
  replay.message("assistant", "About an hour.");

  const assembler = new PromptAssembler(
    fakeDatabase(new Map([[subject.id, replay.events]])),
    directory,
  );

  expect(await assembler.transcript(subject)).toBe(
    '# Chef Thread "Bake bread"\n\n## User\n\nHow long should it rise?\n\n## Assistant\n\nAbout an hour.\n',
  );

  const empty = thread("Empty");

  expect(await assembler.transcript(empty)).toBe('# Chef Thread "Empty"\n\n(No messages yet.)\n');

  const long = thread("Long");
  const longReplay = conversation(long.id, randomUUID());

  longReplay.message("user", "a".repeat(200_000), "tail");

  const truncated = await new PromptAssembler(
    fakeDatabase(new Map([[long.id, longReplay.events]])),
    directory,
  ).transcript(long);

  expect(truncated.startsWith('# Chef Thread "Long"\n\n(Earlier messages omitted.)\n\n')).toBe(
    true,
  );

  expect(truncated.endsWith("atail\n")).toBe(true);
  expect(truncated).not.toContain("## User");
});

test("attached context explains mentions, includes skills and splits attachments", async () => {
  const repositoryId = randomUUID();
  const workspace = path.join(directory, "workspace");
  const project: Project = {
    id: randomUUID(),
    name: "Bakery",
    image: null,
    archivedAt: null,
    repositories: [
      {
        id: repositoryId,
        name: "oven",
        repositoryPath: workspace,
        remoteUrl: null,
        provider: null,
        owner: null,
        avatarUrl: null,
        baseBranch: null,
      },
    ],
  };

  const current = thread("Current", [{ repositoryId, branch: null, workspacePath: workspace }]);
  const other = thread("Other", [{ repositoryId, branch: "chef/rise", workspacePath: workspace }]);
  const otherReplay = conversation(other.id, randomUUID());

  otherReplay.message("user", "Proof the dough.");

  const skillDirectory = path.join(directory, "skills", "knead");

  await mkdir(skillDirectory, { recursive: true });
  await writeFile(path.join(skillDirectory, "SKILL.md"), "Knead for ten minutes.");

  const skills: LocatedSkill[] = [
    { name: "knead", description: "", scope: "project", directory: skillDirectory },
    { name: "shape", description: "", scope: "user", directory: path.join(directory, "user") },
  ];

  const image = { id: randomUUID(), name: "crumb.png", mediaType: "image/png", size: png.length };
  const notes = { id: randomUUID(), name: "notes.txt", mediaType: "text/plain", size: 5 };

  for (const [attachment, bytes] of [
    [image, png],
    [notes, Buffer.from("flour")],
  ] as const) {
    await mkdir(path.join(directory, "attachments", attachment.id), { recursive: true });
    await writeFile(path.join(directory, "attachments", attachment.id, attachment.name), bytes);
  }

  const prompt = "@oven @src/main.ts @Other @knead @shape @oven";
  const at = (text: string, from = 0) => prompt.indexOf(text, from);
  const request: MessageContext = {
    mentions: [
      { start: 0, end: 5, target: { type: "repository", repositoryId } },
      {
        start: at("@src"),
        end: at("@src") + 12,
        target: { type: "file", repositoryId, path: "src/main.ts" },
      },
      {
        start: at("@Other"),
        end: at("@Other") + 6,
        target: { type: "thread", threadId: other.id },
      },
      { start: at("@knead"), end: at("@knead") + 6, target: { type: "skill", name: "knead" } },
      { start: at("@shape"), end: at("@shape") + 6, target: { type: "skill", name: "shape" } },
      {
        start: at("@oven", 1),
        end: at("@oven", 1) + 5,
        target: { type: "repository", repositoryId },
      },
    ],
    attachments: [image, notes],
  };

  const assembler = new PromptAssembler(
    fakeDatabase(new Map([[other.id, otherReplay.events]]), [current, other]),
    directory,
  );

  const attached = await assembler.attachedContext(current, project, prompt, request, skills);
  const mentionDirectory = path.join(directory, "thread-mentions", current.id);
  const mentionPath = path.join(mentionDirectory, `${other.id}.md`);
  const notesDirectory = path.join(directory, "attachments", notes.id);

  expect(attached.images).toEqual([{ mediaType: "image/png", base64: png.toString("base64") }]);
  expect(attached.directories).toEqual([mentionDirectory, notesDirectory]);
  expect(await readFile(mentionPath, "utf8")).toBe(
    '# Chef Thread "Other"\n\n## User\n\nProof the dough.\n',
  );

  expect(attached.section).toBe(
    [
      "\n\nContext the user attached to this message (read the files when relevant):",
      "Mentions in the user prompt, by their exact text:",
      `- "@oven" means the Repository oven, whose workspace is ${workspace}`,
      `- "@src/main.ts" means the file ${path.join(workspace, "src/main.ts")} (Repository oven)`,
      `- "@Other" means the other Chef Thread "Other"; its conversation so far is in ${mentionPath}, and its workspaces are oven at ${workspace} on branch chef/rise`,
      `- "@knead" means the Repository skill "knead": before answering, follow it (included below); its files are in ${skillDirectory}.`,
      '- "@shape" means the skill "shape": before answering, invoke the Skill tool with the skill "shape" and follow it.',
      "Attached files:",
      `- ${path.join(notesDirectory, "notes.txt")} (notes.txt, text/plain, 5 bytes)`,
      "Attached images, included with this message: crumb.png",
      '<skill name="knead">',
      "Knead for ten minutes.",
      "</skill>",
    ].join("\n"),
  );

  expect(
    await assembler.attachedContext(current, project, "hi", { mentions: [], attachments: [] }, []),
  ).toEqual({ section: "", images: [], directories: [] });
});

test("attached context rejects mentions it cannot resolve", async () => {
  const repositoryId = randomUUID();
  const workspace = path.join(directory, "workspace");
  const project: Project = {
    id: randomUUID(),
    name: "Bakery",
    image: null,
    archivedAt: null,
    repositories: [
      {
        id: repositoryId,
        name: "oven",
        repositoryPath: workspace,
        remoteUrl: null,
        provider: null,
        owner: null,
        avatarUrl: null,
        baseBranch: null,
      },
    ],
  };

  const current = thread("Current", [{ repositoryId, branch: null, workspacePath: workspace }]);
  const assembler = new PromptAssembler(fakeDatabase(new Map(), [current]), directory);
  const context = (target: MessageContext["mentions"][number]["target"]) =>
    assembler.attachedContext(
      current,
      project,
      "@x",
      { mentions: [{ start: 0, end: 2, target }], attachments: [] },
      [],
    );

  await expect(context({ type: "file", repositoryId, path: "../escape" })).rejects.toThrow(
    "A mentioned file is outside its Repository.",
  );

  await expect(context({ type: "repository", repositoryId: randomUUID() })).rejects.toThrow(
    "A mentioned Repository has no workspace in this Thread.",
  );

  await expect(context({ type: "thread", threadId: randomUUID() })).rejects.toThrow(
    "A mentioned Thread no longer exists.",
  );

  await expect(context({ type: "skill", name: "gone" })).rejects.toThrow(
    'The skill "gone" is no longer available.',
  );
});

test("attached context quotes each replied message under its chip text", async () => {
  const current = thread("Current");
  const project: Project = {
    id: current.projectId,
    name: "Bakery",
    image: null,
    archivedAt: null,
    repositories: [],
  };

  const prompt = "↩ Proof longer which tin? And ↩ Use rye why?";
  const request: MessageContext = {
    mentions: [
      {
        start: 0,
        end: 14,
        target: {
          type: "message",
          messageId: randomUUID(),
          role: "assistant",
          excerpt: "Proof longer.\nThen bake.",
        },
      },
      {
        start: 30,
        end: 39,
        target: { type: "message", messageId: randomUUID(), role: "user", excerpt: "Use rye" },
      },
    ],
    attachments: [],
  };

  const assembler = new PromptAssembler(fakeDatabase(new Map(), [current]), directory);
  const attached = await assembler.attachedContext(current, project, prompt, request, []);

  expect(attached.section).toBe(
    [
      "",
      "",
      "Context the user attached to this message (read the files when relevant):",
      "Mentions in the user prompt, by their exact text:",
      '- "↩ Proof longer" means the user is replying to this excerpt of one of your earlier responses in this conversation:',
      "  > Proof longer.",
      "  > Then bake.",
      '- "↩ Use rye" means the user is replying to this excerpt of one of their earlier prompts in this conversation:',
      "  > Use rye",
    ].join("\n"),
  );
});
