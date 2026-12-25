import type { Prompt } from "./prompt";

export type MissionSeed = {
  readonly server: string;
  readonly projectId: string | null;
  readonly prompt: Prompt;
  readonly draftId?: string;
  readonly branches?: Readonly<Record<string, string>>;
};

let waiting: MissionSeed | null = null;

export function seedMission(seed: MissionSeed): void {
  waiting = seed;
}

export function takeSeed(): MissionSeed | null {
  const seed = waiting;
  waiting = null;

  return seed;
}

const agentPrompts = new Map<string, Prompt>();

export function seedAgentPrompt(botId: string, prompt: Prompt): void {
  agentPrompts.set(botId, prompt);
}

export function takeAgentPrompt(botId: string): Prompt | null {
  const prompt = agentPrompts.get(botId) ?? null;
  agentPrompts.delete(botId);

  return prompt;
}
