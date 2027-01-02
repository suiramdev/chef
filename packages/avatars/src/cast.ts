import {
  type AgentAvatarId,
  type AvatarAccessory,
  avatarAccessories,
  avatarEyes,
  type AvatarPresetId,
  avatarShapes,
  type CustomAvatarId,
} from "@chef/domain";

export interface AvatarLook {
  readonly color: string;
  readonly accessory: AvatarAccessory;
}

export const palette: ReadonlyArray<{ readonly name: string; readonly color: string }> = [
  { name: "Beet", color: "#c4616f" },
  { name: "Cherry", color: "#eb5161" },
  { name: "Tomato", color: "#f66b54" },
  { name: "Paprika", color: "#fb6939" },
  { name: "Caramel", color: "#c98944" },
  { name: "Apricot", color: "#fba634" },
  { name: "Mustard", color: "#edbe32" },
  { name: "Olive", color: "#a6bc2f" },
  { name: "Pea", color: "#7dba36" },
  { name: "Basil", color: "#3fa768" },
  { name: "Mint", color: "#34b88f" },
  { name: "Kelp", color: "#36a3a3" },
  { name: "Blueberry", color: "#499ce4" },
  { name: "Juniper", color: "#568afb" },
  { name: "Grape", color: "#8969fa" },
  { name: "Plum", color: "#a572dd" },
  { name: "Radish", color: "#e16fce" },
  { name: "Guava", color: "#ee5da1" },
  { name: "Cinnamon", color: "#af8164" },
  { name: "Cocoa", color: "#a88771" },
  { name: "Oat", color: "#b1a69a" },
  { name: "Pepper", color: "#868d97" },
  { name: "Sea Salt", color: "#889bc1" },
];

const presets: Readonly<Record<AvatarPresetId, AvatarLook>> = {
  chef: { color: "#878fa1", accessory: "none" },
  fox: { color: "#fba634", accessory: "crown" },
  pup: { color: "#3fa768", accessory: "headphones" },
  alien: { color: "#568afb", accessory: "glasses" },
  spider: { color: "#fb6939", accessory: "antennae" },
  turtle: { color: "#36a3a3", accessory: "orbit" },
  cat: { color: "#edbe32", accessory: "cap" },
  moth: { color: "#af8164", accessory: "pencil" },
  squid: { color: "#868d97", accessory: "bolt" },
  imp: { color: "#ee5da1", accessory: "beret" },
  chick: { color: "#eb5161", accessory: "friedEgg" },
  rabbit: { color: "#8969fa", accessory: "flower" },
  snail: { color: "#c98944", accessory: "catEars" },
  crab: { color: "#f66b54", accessory: "stem" },
  whale: { color: "#499ce4", accessory: "scarf" },
  hedgehog: { color: "#a88771", accessory: "bearEars" },
  snake: { color: "#7dba36", accessory: "sprout" },
  elephant: { color: "#889bc1", accessory: "headphones" },
  bull: { color: "#c4616f", accessory: "flame" },
  bat: { color: "#a572dd", accessory: "bow" },
  dino: { color: "#34b88f", accessory: "leaf" },
  caterpillar: { color: "#a6bc2f", accessory: "antennae" },
  sheep: { color: "#b1a69a", accessory: "beret" },
  octopus: { color: "#e16fce", accessory: "catEars" },
};

const accessoryNames: Readonly<Record<AvatarAccessory, string>> = {
  none: "No accessory",
  crown: "Crown",
  headphones: "Headphones",
  glasses: "Glasses",
  antennae: "Antennae",
  orbit: "Orbit",
  cap: "Cap",
  pencil: "Pencil",
  bolt: "Bolt",
  beret: "Beret",
  friedEgg: "Fried egg",
  flower: "Flower",
  sprout: "Sprout",
  catEars: "Cat ears",
  stem: "Tomato stem",
  scarf: "Scarf",
  bearEars: "Bear ears",
  bow: "Bow",
  leaf: "Leaf",
  flame: "Flame",
};

const wearable = avatarAccessories.filter((accessory) => accessory !== "none");

const isPreset = (id: AgentAvatarId): id is AvatarPresetId => Object.hasOwn(presets, id);

function accessoryFor(shape: string, eyes: string): AvatarAccessory {
  const place =
    avatarShapes.findIndex((name) => name === shape) * avatarEyes.length +
    avatarEyes.findIndex((name) => name === eyes);

  return wearable[Math.max(0, place) % wearable.length] ?? "none";
}

export function lookOf(id: AgentAvatarId): AvatarLook {
  if (isPreset(id)) return presets[id];
  const [kind = "", color = "", detail = ""] = id.split("-");

  return {
    color: `#${color}`,
    accessory:
      kind === "toque"
        ? (avatarAccessories.find((name) => name === detail) ?? "none")
        : accessoryFor(kind, detail),
  };
}

export const avatarOf = ({ color, accessory }: AvatarLook): CustomAvatarId =>
  `toque-${color.slice(1).toLowerCase()}-${accessory}`;

export const accessoryName = (accessory: AvatarAccessory): string => accessoryNames[accessory];

export const colorName = (color: string): string =>
  palette.find((swatch) => swatch.color === color)?.name ?? "Custom color";

function anyUnused<T>(all: ReadonlyArray<T>, used: ReadonlyArray<T>): T {
  const free = all.filter((item) => !used.includes(item));
  const choices = free.length > 0 ? free : all;

  return choices[Math.floor(Math.random() * choices.length)]!;
}

export function randomAvatar(
  taken: ReadonlyArray<AgentAvatarId>,
  current?: AgentAvatarId,
): CustomAvatarId {
  const looks = [...taken, ...(current ? [current] : [])].map(lookOf);

  return avatarOf({
    color: anyUnused(
      palette.map(({ color }) => color),
      looks.map(({ color }) => color),
    ),
    accessory: anyUnused(
      wearable,
      looks.map(({ accessory }) => accessory),
    ),
  });
}
