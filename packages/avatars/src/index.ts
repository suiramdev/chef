export { accessoryName, avatarOf, colorName, lookOf, palette, randomAvatar } from "./cast";
export type { AgentMood } from "./moods";
export type { Role, Seat } from "./stage";
export { stillOf } from "./stills";
export { inkOn, toneOf } from "./tone";
export { outlineOf } from "./toque";

export const openStage = async () => (await import("./stage")).openStage();
