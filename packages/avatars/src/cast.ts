import {
  type AgentAvatarId,
  type AvatarEyes,
  avatarEyes,
  type AvatarPresetId,
  type AvatarShape,
  avatarShapes,
  type CustomAvatarId,
} from "@chef/domain";

export interface AvatarLook {
  readonly shape: AvatarShape;
  readonly color: string;
  readonly eyes: AvatarEyes;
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
  chef: { shape: "square", color: "#878fa1", eyes: "round" },
  fox: { shape: "diamond", color: "#fba634", eyes: "angry" },
  pup: { shape: "halfCircle", color: "#3fa768", eyes: "lean" },
  alien: { shape: "circle", color: "#568afb", eyes: "odd" },
  spider: { shape: "triangle", color: "#fb6939", eyes: "angry" },
  turtle: { shape: "pentagon", color: "#36a3a3", eyes: "sleepy" },
  cat: { shape: "hexagon", color: "#edbe32", eyes: "round" },
  moth: { shape: "square", color: "#af8164", eyes: "sleepy" },
  squid: { shape: "diamond", color: "#868d97", eyes: "lean" },
  imp: { shape: "triangle", color: "#ee5da1", eyes: "wink" },
  chick: { shape: "pill", color: "#eb5161", eyes: "round" },
  rabbit: { shape: "pentagon", color: "#8969fa", eyes: "wide" },
  snail: { shape: "circle", color: "#c98944", eyes: "lean" },
  crab: { shape: "halfCircle", color: "#f66b54", eyes: "round" },
  whale: { shape: "pill", color: "#499ce4", eyes: "sleepy" },
  hedgehog: { shape: "hexagon", color: "#a88771", eyes: "round" },
  snake: { shape: "diamond", color: "#7dba36", eyes: "sly" },
  elephant: { shape: "pentagon", color: "#889bc1", eyes: "lean" },
  bull: { shape: "halfCircle", color: "#c4616f", eyes: "angry" },
  bat: { shape: "triangle", color: "#a572dd", eyes: "wink" },
  dino: { shape: "hexagon", color: "#34b88f", eyes: "wide" },
  caterpillar: { shape: "pill", color: "#a6bc2f", eyes: "odd" },
  sheep: { shape: "square", color: "#b1a69a", eyes: "sleepy" },
  octopus: { shape: "circle", color: "#e16fce", eyes: "round" },
};

const shapeNames: Readonly<Record<AvatarShape, string>> = {
  circle: "Circle",
  halfCircle: "Half circle",
  triangle: "Triangle",
  square: "Square",
  diamond: "Diamond",
  pentagon: "Pentagon",
  hexagon: "Hexagon",
  pill: "Pill",
};

const isPreset = (id: AgentAvatarId): id is AvatarPresetId => Object.hasOwn(presets, id);

export function lookOf(id: AgentAvatarId): AvatarLook {
  if (isPreset(id)) return presets[id];
  const [shape, color, eyes] = id.split("-");

  return {
    shape: avatarShapes.find((name) => name === shape) ?? "circle",
    color: `#${color}`,
    eyes: avatarEyes.find((name) => name === eyes) ?? "round",
  };
}

export const avatarOf = ({ shape, color, eyes }: AvatarLook): CustomAvatarId =>
  `${shape}-${color.slice(1).toLowerCase()}-${eyes}`;

export const shapeName = (shape: AvatarShape): string => shapeNames[shape];

export const colorName = (color: string): string =>
  palette.find((swatch) => swatch.color === color)?.name ?? "Custom color";
