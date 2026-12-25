export { avatarOf, colorName, lookOf, palette, shapeName } from "./cast";
export { cotton, gazes, inkOn } from "./face";
export { hatLobes } from "./felt";
export { posing } from "./figure";
export { layoutOf } from "./layout";
export type { AgentMood } from "./moods";
export type { Role, Seat } from "./stage";
export { stillOf } from "./stills";

export const openStage = async () => (await import("./stage")).openStage();
