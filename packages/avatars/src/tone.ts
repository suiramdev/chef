export interface Tone {
  readonly top: string;
  readonly middle: string;
  readonly low: string;
}

type Triple = readonly [number, number, number];

const inks = { dark: "#1c1917", light: "#ffffff" } as const;
const readableContrast = 2.3;
const kept = new Map<string, Tone>();

const channels = (color: string): Triple => [
  Number.parseInt(color.slice(1, 3), 16),
  Number.parseInt(color.slice(3, 5), 16),
  Number.parseInt(color.slice(5, 7), 16),
];

const hexOf = (parts: ReadonlyArray<number>): string =>
  `#${parts
    .map((part) =>
      Math.round(Math.min(255, Math.max(0, part)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

export function blend(from: string, to: string, share: number): string {
  const target = channels(to);

  return hexOf(channels(from).map((part, index) => part + (target[index]! - part) * share));
}

export function luma(color: string): number {
  const [red, green, blue] = channels(color);

  return 0.3 * red + 0.59 * green + 0.11 * blue;
}

const linear = (part: number) => {
  const level = part / 255;

  return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
};

const encoded = (level: number) =>
  255 * (level <= 0.0031308 ? 12.92 * level : 1.055 * level ** (1 / 2.4) - 0.055);

function toOklch(color: string): Triple {
  const [red, green, blue] = channels(color);
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const medium = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const greenRed = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const blueYellow = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;

  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    Math.hypot(greenRed, blueYellow),
    (Math.atan2(blueYellow, greenRed) * 180) / Math.PI,
  ];
}

function levelsOf([lightness, chroma, hue]: Triple): Triple {
  const angle = (hue * Math.PI) / 180;
  const greenRed = chroma * Math.cos(angle);
  const blueYellow = chroma * Math.sin(angle);
  const long = (lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow) ** 3;
  const medium = (lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow) ** 3;
  const short = (lightness - 0.0894841775 * greenRed - 1.291485548 * blueYellow) ** 3;

  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

function fromOklch([lightness, chroma, hue]: Triple): string {
  let fitting = chroma;
  let levels = levelsOf([lightness, fitting, hue]);

  while (fitting > 0.001 && levels.some((level) => level < -0.002 || level > 1.002)) {
    fitting *= 0.96;
    levels = levelsOf([lightness, fitting, hue]);
  }

  return hexOf(levels.map(encoded));
}

const towards = (hue: number, target: number, most: number) => {
  const gap = ((target - hue + 540) % 360) - 180;

  return hue + Math.max(-most, Math.min(most, gap));
};

const isWarm = (hue: number) => hue > -45 && hue < 115;

export function toneOf(color: string): Tone {
  const seen = kept.get(color);

  if (seen) return seen;
  const [lightness, chroma, hue] = toOklch(color);
  const warm = isWarm(hue);
  const turning = hue > 110 && hue < 155 ? 0.3 : 1;
  const top = fromOklch([
    Math.min(0.97, lightness + 0.09),
    chroma * 1.2,
    towards(hue, warm ? 95 : 180, 14 * turning),
  ]);

  const low = fromOklch([
    Math.max(0.08, lightness - 0.19),
    chroma * 1.35,
    towards(hue, warm ? 25 : 272, 26 * turning),
  ]);

  const tone = { top, middle: blend(color, low, 0.36), low };

  kept.set(color, tone);

  return tone;
}

const brightness = (color: string) => {
  const [red, green, blue] = channels(color);

  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
};

export const contrast = (one: string, other: string): number => {
  const [dim = 0, bright = 0] = [brightness(one), brightness(other)].toSorted((a, b) => a - b);

  return (bright + 0.05) / (dim + 0.05);
};

export const isDark = (color: string): boolean => contrast(inks.dark, color) < 2.2;

export const inkOn = (color: string): string =>
  contrast(inks.light, toneOf(color).middle) >= readableContrast ? inks.light : inks.dark;
