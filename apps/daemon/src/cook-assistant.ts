import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import type { Database } from "@chef/database";
import {
  type AgentAccount,
  AgentHarnessId,
  ApprovalMode,
  type Bot,
  botDescriptionLimit,
  botInstructionsLimit,
  botTitleLimit,
  cookAssistantQuestionLimit,
  CookSheet,
  type CookAssistantTurn,
  type HarnessId,
  type Project,
} from "@chef/domain";
import type { CookAssistantTurnCommand } from "@chef/protocol";
import { Option, Schema } from "effect";

import type { AgentAccountManager } from "./agent-accounts";
import { resolveDefaultBotId } from "./bots";
import { EngineRegistry } from "./engines/EngineRegistry";
import { ThreadError } from "./threads";
import { makeGenerate, type Generate } from "./threads/Generation";
import { GenerationRequests, type GenerationRequestsConfig } from "./threads/GenerationRequests";

export const cookAssistantRequests: GenerationRequestsConfig = {
  timeout: 120_000,
  messages: {
    busy: "The cook assistant is already answering.",
    stopped: "Stopped.",
    timedOut: "The AI took too long. Try again or pick a faster model.",
    failed: "The cook assistant couldn't answer. Try again.",
  },
};

export const cookAssistantFallbackHarnesses = ["claude", "codex", "opencode"] as const;

export const cookAssistantDisabledMessage =
  "The cook assistant needs Claude, Codex or OpenCode. Add or turn on one of these agent accounts in Settings, or start from a blank cook.";

type CookAssistantSnapshot = {
  readonly agentAccounts: ReadonlyArray<AgentAccount>;
  readonly bots: ReadonlyArray<Pick<Bot, "id" | "harnessId" | "agentAccountId">>;
  readonly defaultBotId: string | null;
  readonly projects: ReadonlyArray<Pick<Project, "id" | "name" | "archivedAt">>;
};

type CookAssistantDatabase = Pick<Database, "recordGenerationUsage"> & {
  snapshot(): Promise<CookAssistantSnapshot>;
};

const generates = (harnessId: HarnessId) =>
  EngineRegistry.find(harnessId)?.capabilities.tools.structuredOutput === true;

export function cookAssistantAccount(
  snapshot: Pick<CookAssistantSnapshot, "agentAccounts" | "bots" | "defaultBotId">,
): AgentAccount | null {
  const accounts = snapshot.agentAccounts.filter(
    (account) => account.enabled && generates(account.harnessId),
  );

  const defaultBotId = resolveDefaultBotId(snapshot.defaultBotId, snapshot.bots);
  const bot = snapshot.bots.find((item) => item.id === defaultBotId);

  const preferred = bot
    ? bot.agentAccountId === null
      ? accounts.find((account) => account.harnessId === bot.harnessId)
      : accounts.find((account) => account.id === bot.agentAccountId)
    : undefined;

  return (
    preferred ??
    cookAssistantFallbackHarnesses
      .map((harnessId) => accounts.find((account) => account.harnessId === harnessId))
      .find((account) => account !== undefined) ??
    null
  );
}

const ProposedSheet = Schema.Struct({
  name: CookSheet.fields.name,
  title: CookSheet.fields.title,
  description: CookSheet.fields.description,
  instructions: CookSheet.fields.instructions,
  harnessId: AgentHarnessId,
  approvalMode: ApprovalMode,
  availability: Schema.Struct({
    type: Schema.Literals(["everywhere", "outside-projects", "selected-projects"]),
    projectIds: Schema.Array(Schema.String),
  }),
});

const Reply = Schema.Struct({
  type: Schema.Literals(["question", "sheet"]),
  question: Schema.NullOr(Schema.String),
  sheet: Schema.NullOr(ProposedSheet),
});

const projectIdsSchema = (projectIds: ReadonlyArray<string>): Schema.Json =>
  projectIds.length
    ? { type: "array", items: { type: "string", enum: [...projectIds] } }
    : { type: "array", maxItems: 0, items: { type: "string" } };

const sheetSchema = (harnessIds: ReadonlyArray<string>, projectIds: ReadonlyArray<string>) => ({
  type: "object",
  additionalProperties: false,
  required: [
    "name",
    "title",
    "description",
    "instructions",
    "harnessId",
    "approvalMode",
    "availability",
  ],
  properties: {
    name: { type: "string", minLength: 1, maxLength: 64 },
    title: { type: "string", minLength: 1, maxLength: botTitleLimit },
    description: { type: "string", maxLength: botDescriptionLimit },
    instructions: { type: "string", minLength: 1, maxLength: botInstructionsLimit },
    harnessId: { type: "string", enum: harnessIds },
    approvalMode: { type: "string", enum: ["ask", "auto"] },
    availability: {
      type: "object",
      additionalProperties: false,
      required: ["type", "projectIds"],
      properties: {
        type: {
          type: "string",
          enum: projectIds.length
            ? ["everywhere", "outside-projects", "selected-projects"]
            : ["everywhere", "outside-projects"],
        },
        projectIds: projectIdsSchema(projectIds),
      },
    },
  },
});

const replySchema = (
  forced: boolean,
  harnessIds: ReadonlyArray<string>,
  projectIds: ReadonlyArray<string>,
) => ({
  type: "object",
  additionalProperties: false,
  required: ["type", "question", "sheet"],
  properties: {
    type: { type: "string", enum: forced ? ["sheet"] : ["question", "sheet"] },
    question: { type: ["string", "null"], maxLength: 500 },
    sheet: { anyOf: [sheetSchema(harnessIds, projectIds), { type: "null" }] },
  },
});

const unexpected = () => new ThreadError("The AI returned an unexpected result. Try again.");

const invalidSheet = () => new ThreadError("The AI returned an incomplete cook sheet. Try again.");

export class CookAssistant {
  private readonly requests: GenerationRequests;

  constructor(
    private readonly database: CookAssistantDatabase,
    private readonly dataDirectory: string,
    private readonly accounts: Pick<AgentAccountManager, "resolve">,
    private readonly generate: Generate = makeGenerate(database),
    config: GenerationRequestsConfig = cookAssistantRequests,
  ) {
    this.requests = new GenerationRequests(config);
  }

  cancel(requestId: string): void {
    this.requests.cancel(requestId);
  }

  close(): void {
    this.requests.close();
  }

  turn(command: CookAssistantTurnCommand): Promise<CookAssistantTurn> {
    return this.requests.run(command.requestId, async (signal): Promise<CookAssistantTurn> => {
      const snapshot = await this.database.snapshot();
      const account = cookAssistantAccount(snapshot);

      if (!account) return { type: "disabled", message: cookAssistantDisabledMessage };

      const agent = await this.accounts.resolve(account.id);
      const scratch = join(this.dataDirectory, "cook-assistant");
      await mkdir(scratch, { recursive: true, mode: 0o700 });

      const harnessIds = [
        ...new Set(
          snapshot.agentAccounts
            .filter((item) => item.enabled && Schema.is(AgentHarnessId)(item.harnessId))
            .map((item) => item.harnessId),
        ),
      ];

      const projects = snapshot.projects.filter((project) => !project.archivedAt);
      const asked = command.transcript.filter((message) => message.role === "assistant").length;
      const forced = asked >= cookAssistantQuestionLimit;

      const instructions = [
        "You help a developer hire a cook: an AI agent persona in Chef with a name, a job title, a short description, standing instructions, the harness it runs on, an approval mode and where it is available.",
        "Read the thread so far. Either ask exactly one short, focused question that fills the most important missing part of the cook sheet, or, once you know enough, return the complete sheet.",
        "Never ask about something the developer already answered. Prefer sensible defaults over questions: a single question per turn, and skip questions whose answer you can reasonably infer.",
        `You may ask at most ${cookAssistantQuestionLimit} questions in total. You have asked ${asked}.`,
        forced
          ? "You have used every question: return the complete sheet now, filling any remaining gap with a sensible default."
          : 'Set type to "question" with the question text and a null sheet, or type to "sheet" with the sheet and a null question.',
        'The sheet: name is a short first name or handle (at most 64 characters); title is the job title; description is one or two sentences on what the cook does; instructions are the cook\'s standing instructions written to it in the second person ("You are…"), concrete and actionable.',
        `harnessId is one of ${harnessIds.join(", ")}; use ${account.harnessId} unless the developer asks for another. approvalMode is "ask" unless the developer wants the cook to act without asking.`,
        projects.length
          ? 'availability.type is "everywhere", "outside-projects" (personal missions outside code projects) or "selected-projects" with projectIds from the list below; projectIds is empty otherwise.'
          : 'availability.type is "everywhere" or "outside-projects" (personal missions outside code projects); projectIds is empty.',
        "Write in the developer's language. Return only the structured result. Do not use tools.",
        ...(projects.length
          ? [
              "<projects>",
              ...projects.map((project) => `${project.id} ${project.name}`),
              "</projects>",
            ]
          : []),
        "<thread>",
        ...command.transcript.map(
          (message) => `<${message.role}>\n${message.text}\n</${message.role}>`,
        ),
        "</thread>",
      ];

      const result = await this.generate({
        kind: "cook-assistant",
        agent,
        model: agent.defaultModel,
        effort: agent.defaultEffort,
        cwd: await realpath(scratch),
        signal,
        schema: replySchema(
          forced,
          harnessIds,
          projects.map((project) => project.id),
        ),
        prompt: instructions.join("\n"),
        toolDenial: { message: "The cook assistant can't use tools.", interrupt: true },
      });

      const decoded = Schema.decodeUnknownOption(Reply)(result.structuredOutput);

      if (Option.isNone(decoded))
        throw Schema.is(Schema.Struct({ type: Schema.Literal("sheet") }))(result.structuredOutput)
          ? invalidSheet()
          : unexpected();

      const reply = decoded.value;

      if (reply.type === "question") {
        const question = reply.question?.trim();

        if (forced || !question) throw unexpected();

        return { type: "question", question };
      }

      if (!reply.sheet) throw invalidSheet();
      const { availability, ...proposed } = reply.sheet;

      const sheet = Schema.decodeUnknownOption(CookSheet)({
        ...proposed,
        name: proposed.name.trim(),
        title: proposed.title.trim(),
        description: proposed.description.trim(),
        instructions: proposed.instructions.trim(),
        image: null,
        agentAccountId: proposed.harnessId === account.harnessId ? account.id : null,
        model: null,
        effort: null,
        skills: [],
        mcpServers: [],
        availability:
          availability.type === "selected-projects"
            ? { type: availability.type, projectIds: availability.projectIds }
            : { type: availability.type },
      });

      const known = new Set(projects.map((project) => project.id));

      if (
        Option.isNone(sheet) ||
        !sheet.value.instructions ||
        !harnessIds.includes(sheet.value.harnessId) ||
        (sheet.value.availability.type === "selected-projects" &&
          (sheet.value.availability.projectIds.length === 0 ||
            sheet.value.availability.projectIds.some((id) => !known.has(id))))
      )
        throw invalidSheet();

      return { type: "sheet", sheet: sheet.value };
    });
  }
}
