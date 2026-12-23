export { cast } from "./cast";
export type { AgentMood } from "./moods";
export { posters } from "./posters";
export type { Role, Seat } from "./stage";

export const openStage = async () => (await import("./stage")).openStage();
