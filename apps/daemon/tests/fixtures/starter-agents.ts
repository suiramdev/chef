import { randomUUID } from "node:crypto";

import type { Bot } from "@chef/domain";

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
  {
    name: "Recruiter",
    title: "Agent designer",
    description: "Designs an agent for a job the user describes.",
    instructions: "Ask a few questions about the job, then create the agent.",
    avatar: "chick",
    skills: { type: "selected", names: ["manage-agents"] },
  },
] as const;

export const starterAgents = (): ReadonlyArray<Omit<Bot, "position">> =>
  team.map((agent) => ({
    ...agent,
    id: randomUUID(),
    image: null,
    harnessId: "chef",
    agentAccountId: null,
    model: null,
    effort: null,
    approvalMode: "auto",
    mcpServers: [],
    availability: { type: "everywhere" },
    createdAt: new Date().toISOString(),
    archivedAt: null,
  }));
