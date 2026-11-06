export type Art = {
  shapes: ReadonlyArray<{ d: string; fill: string }>;
  stems: ReadonlyArray<string>;
  marks: ReadonlyArray<{ d: string; color: string; width: number }>;
};

export type Fruit = Art & { juice: string; flesh: string };

export const ART_UNITS = 100;
export const ART_RADIUS = 36;
export const INK = "#080808";
export const RIM = "#ffffff";
export const RIM_WIDTH = 16;
export const INK_WIDTH = 10;

const leaf = "#84cc16";
const shine = (d: string) => ({ d, color: RIM, width: 6 });

const circle = (cx: number, cy: number, r: number) =>
  `M${cx} ${cy - r} A${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z`;

export const FRUITS: ReadonlyArray<Fruit> = [
  {
    juice: "#ef4444",
    flesh: "#fef9c3",
    shapes: [
      {
        d: "M50 30 C62 20 86 26 86 52 C86 76 68 88 58 86 C54 85 52 84 50 84 C48 84 46 85 42 86 C32 88 14 76 14 52 C14 26 38 20 50 30 Z",
        fill: "#ef4444",
      },
      { d: "M54 24 C58 12 70 10 78 12 C74 22 64 28 54 24 Z", fill: leaf },
    ],
    stems: ["M50 32 C50 24 51 18 54 12"],
    marks: [shine("M28 48 C28 42 31 38 35 36")],
  },
  {
    juice: "#fb923c",
    flesh: "#fed7aa",
    shapes: [
      { d: circle(50, 52, 36), fill: "#fb923c" },
      { d: "M50 17 C52 8 62 6 70 8 C66 16 58 20 50 17 Z", fill: leaf },
    ],
    stems: [],
    marks: [shine("M27 48 C28 41 32 36 37 33"), { d: "M50 22 L50 24", color: INK, width: 5 }],
  },
  {
    juice: "#facc15",
    flesh: "#fef08a",
    shapes: [
      {
        d: "M12 52 C12 49 16 46 21 44 C30 24 70 24 79 44 C84 46 88 49 88 52 C88 55 84 58 79 60 C70 80 30 80 21 60 C16 58 12 55 12 52 Z",
        fill: "#facc15",
      },
    ],
    stems: [],
    marks: [shine("M30 46 C34 39 41 35 49 34")],
  },
  {
    juice: "#f43f5e",
    flesh: "#fb7185",
    shapes: [{ d: circle(50, 50, 36), fill: "#22c55e" }],
    stems: [],
    marks: [
      { d: "M50 20 C42 36 42 64 50 80", color: "#15803d", width: 6 },
      { d: "M31 27 C24 41 24 59 31 73", color: "#15803d", width: 6 },
      { d: "M69 27 C76 41 76 59 69 73", color: "#15803d", width: 6 },
    ],
  },
  {
    juice: "#a3e635",
    flesh: "#ecfccb",
    shapes: [
      {
        d: "M50 18 C58 18 60 28 62 38 C64 46 82 54 82 70 C82 84 68 92 50 92 C32 92 18 84 18 70 C18 54 36 46 38 38 C40 28 42 18 50 18 Z",
        fill: "#a3e635",
      },
      { d: "M54 16 C58 8 66 6 72 8 C68 15 62 18 54 16 Z", fill: leaf },
    ],
    stems: ["M50 20 C50 14 52 10 56 8"],
    marks: [shine("M30 68 C30 62 33 58 37 56")],
  },
  {
    juice: "#fb923c",
    flesh: "#fde68a",
    shapes: [
      {
        d: "M50 28 C58 18 86 20 86 52 C86 76 68 88 50 88 C32 88 14 76 14 52 C14 20 42 18 50 28 Z",
        fill: "#fdba74",
      },
      { d: "M50 27 C46 16 52 10 60 8 C62 18 58 25 50 27 Z", fill: leaf },
    ],
    stems: [],
    marks: [
      { d: "M50 34 C44 47 44 66 48 80", color: INK, width: 5 },
      shine("M26 50 C26 44 29 40 33 38"),
    ],
  },
];

export const BOMB: Art = {
  shapes: [
    { d: "M40 18 L60 18 L60 30 L40 30 Z", fill: "#64748b" },
    { d: circle(50, 54, 30), fill: "#334155" },
  ],
  stems: ["M50 18 C52 12 56 9 62 9"],
  marks: [shine("M34 50 C34 43 37 38 42 35")],
};

export const FUSE_TIP = { x: 62, y: 9 };
