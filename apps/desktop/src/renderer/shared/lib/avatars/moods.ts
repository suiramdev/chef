import type { MoveName } from "./moves";

export type AgentMood =
  | "idle"
  | "thinking"
  | "reading"
  | "working"
  | "waiting"
  | "finished"
  | "failed"
  | "news"
  | "moving";

export const lasting: Readonly<Record<AgentMood, MoveName>> = {
  idle: "idle",
  thinking: "think",
  reading: "look",
  working: "work",
  waiting: "wait",
  finished: "idle",
  failed: "fail",
  news: "idle",
  moving: "walk",
};

const busy: ReadonlySet<AgentMood> = new Set(["thinking", "reading", "working"]);
const engaged: ReadonlySet<AgentMood> = new Set([...busy, "waiting"]);

export function reaction(from: AgentMood, to: AgentMood): MoveName | null {
  if (to === "finished" && engaged.has(from)) return "done";
  if (to === "news") return "perk";
  if (busy.has(to) && !engaged.has(from)) return "nod";

  return null;
}
