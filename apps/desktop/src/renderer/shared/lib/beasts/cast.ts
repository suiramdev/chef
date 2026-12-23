import type { AgentAvatarId } from "@chef/domain";

export type Gaze = "lean" | "wink" | "angry" | "round" | "odd" | "sly" | "wide" | "sleepy";

export interface BeastLook {
  readonly name: string;
  readonly light: string;
  readonly dark: string;
  readonly gaze: Gaze;
}

export const cast: Readonly<Record<AgentAvatarId, BeastLook>> = {
  chef: { name: "Chef", light: "#4d5464", dark: "#a3abbd", gaze: "round" },
  fox: { name: "Fox", light: "#f29200", dark: "#ffb04d", gaze: "angry" },
  pup: { name: "Pup", light: "#0f9148", dark: "#56b277", gaze: "lean" },
  alien: { name: "Alien", light: "#0061f2", dark: "#7f9dff", gaze: "odd" },
  spider: { name: "Spider", light: "#f2501a", dark: "#ff7548", gaze: "angry" },
  turtle: { name: "Turtle", light: "#0a8f8f", dark: "#4bacac", gaze: "sleepy" },
  cat: { name: "Cat", light: "#dba800", dark: "#f5c94a", gaze: "round" },
  moth: { name: "Moth", light: "#8c512c", dark: "#c0977f", gaze: "sleepy" },
  squid: { name: "Squid", light: "#6d757f", dark: "#9299a2", gaze: "lean" },
  imp: { name: "Imp", light: "#e03a8d", dark: "#f46dab", gaze: "wink" },
  chick: { name: "Chick", light: "#dd2a3f", dark: "#f26471", gaze: "round" },
  rabbit: { name: "Rabbit", light: "#5f2eee", dark: "#9d85ff", gaze: "wide" },
  snail: { name: "Snail", light: "#a8661f", dark: "#d99a55", gaze: "lean" },
  crab: { name: "Crab", light: "#e2452f", dark: "#ff7d66", gaze: "round" },
  whale: { name: "Whale", light: "#1477c9", dark: "#62aef0", gaze: "sleepy" },
  hedgehog: { name: "Hedgehog", light: "#7a5a45", dark: "#bd9c86", gaze: "round" },
  snake: { name: "Snake", light: "#4f9400", dark: "#93cc4f", gaze: "sly" },
  elephant: { name: "Elephant", light: "#5b6f95", dark: "#9db0d6", gaze: "lean" },
  bull: { name: "Bull", light: "#97303f", dark: "#d97886", gaze: "angry" },
  bat: { name: "Bat", light: "#7a3fb5", dark: "#b98af0", gaze: "wink" },
  dino: { name: "Dino", light: "#00956b", dark: "#4cc9a0", gaze: "wide" },
  caterpillar: { name: "Caterpillar", light: "#7d9400", dark: "#b9cf45", gaze: "odd" },
  sheep: { name: "Sheep", light: "#8a7f73", dark: "#c4b9ad", gaze: "sleepy" },
  octopus: { name: "Octopus", light: "#c43fb0", dark: "#ee85dc", gaze: "round" },
};
