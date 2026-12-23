import { randomUUID } from "node:crypto";

import { type Bot, MarketplaceManifest } from "@chef/domain";
import { Schema } from "effect";

import recruiter from "../../../../marketplace/agents/dr-eggbot.md" with { type: "text" };
import catalog from "../../../../marketplace/catalog.json";

const { agents } = Schema.decodeUnknownSync(MarketplaceManifest)(catalog);

const team = [
  {
    name: "Lead",
    title: "Team lead",
    description: "Plans the work and hands it to the other agents.",
    instructions: "Plan the work and hand each piece to the agent best suited for it.",
    avatar: "fox",
    skills: { type: "all" },
  },
  {
    name: "Dev",
    title: "Software developer",
    description: "Implements features and fixes bugs across the codebase.",
    instructions: "Keep changes small, and verify them before you report back.",
    avatar: "pup",
    skills: { type: "all" },
  },
  {
    name: "Reviewer",
    title: "Code reviewer",
    description: "Reviews changes for bugs without editing them.",
    instructions: "Report concrete findings, most severe first. Do not edit files.",
    avatar: "alien",
    skills: { type: "all" },
  },
] as const;

const listed = agents.map(({ name, title, description, avatar, builtinSkills }) => ({
  name,
  title,
  description,
  instructions: recruiter.trim(),
  avatar,
  skills: { type: "selected", names: builtinSkills } as const,
}));

export const starterAgents = (): ReadonlyArray<Omit<Bot, "position">> =>
  [...team, ...listed].map((agent) => ({
    ...agent,
    id: randomUUID(),
    image: null,
    harnessId: "pi",
    agentAccountId: null,
    model: null,
    effort: null,
    approvalMode: "auto",
    mcpServers: [],
    availability: { type: "everywhere" },
    createdAt: new Date().toISOString(),
    archivedAt: null,
  }));
