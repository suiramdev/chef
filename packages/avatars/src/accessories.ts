import type { AvatarAccessory } from "@chef/domain";

import { shaded } from "./pixels";
import { blend, isDark, type Tone } from "./tone";

type Pen = CanvasRenderingContext2D;

export interface Fit {
  readonly tone: Tone;
  readonly cell: number;
  readonly flex: number;
  readonly orbit: number;
  readonly wobble: number;
  readonly clock: number;
  readonly upright: boolean;
}

type Draw = (pen: Pen, fit: Fit) => void;

export interface Accessory {
  readonly pivot: readonly [x: number, y: number];
  readonly tossed: number;
  readonly swing: number;
  readonly behind?: Draw;
  readonly onHat?: Draw;
  readonly onFace?: Draw;
}

const turn = Math.PI * 2;
const black = "#1c1917";
const sides = [-1, 1] as const;

function fill(pen: Pen, paint: string | CanvasPattern, shape: () => void) {
  pen.fillStyle = paint;
  pen.beginPath();
  shape();
  pen.fill();
}

function line(pen: Pen, paint: string | CanvasPattern, width: number, shape: () => void) {
  pen.strokeStyle = paint;
  pen.lineWidth = width;
  pen.lineCap = "round";
  pen.lineJoin = "round";
  pen.beginPath();
  shape();
  pen.stroke();
}

const lit = (cell: number, color: string, top: number, bottom: number) =>
  shaded(cell, blend(color, "#ffffff", 0.42), blend(color, "#401028", 0.14), [top, bottom, -6, 6]);

function corners(pen: Pen, points: ReadonlyArray<readonly [x: number, y: number]>) {
  for (const [index, [x, y]] of points.entries())
    if (index === 0) pen.moveTo(x, y);
    else pen.lineTo(x, y);

  pen.closePath();
}

function placed(pen: Pen, x: number, y: number, angle: number, draw: () => void) {
  pen.save();
  pen.translate(x, y);
  pen.rotate(angle);
  draw();
  pen.restore();
}

function mirrored(pen: Pen, side: -1 | 1, draw: () => void) {
  pen.save();

  if (side === -1) {
    pen.translate(100, 0);
    pen.scale(-1, 1);
  }

  draw();
  pen.restore();
}

function leafShape(pen: Pen, length: number) {
  pen.moveTo(0, 0);
  pen.bezierCurveTo(length * 0.2, -length * 0.55, length * 0.8, -length * 0.5, length, 0);
  pen.bezierCurveTo(length * 0.7, length * 0.3, length * 0.25, length * 0.3, 0, 0);
}

function leaf(
  pen: Pen,
  cell: number,
  x: number,
  y: number,
  angle: number,
  length: number,
  color: string,
) {
  placed(pen, x, y, angle, () =>
    fill(pen, lit(cell, color, -length * 0.5, length * 0.35), () => leafShape(pen, length)),
  );
}

function flameShape(pen: Pen, flicker: (offset: number) => number) {
  pen.moveTo(-17, -2);
  pen.bezierCurveTo(-24, -20, -6, -20, -6 + flicker(0), -38);
  pen.bezierCurveTo(6, -32, 6, -24, 8, -22);
  pen.bezierCurveTo(12, -24, 12, -28, 12 + flicker(2), -30);
  pen.bezierCurveTo(26, -18, 22, -6, 16, 0);
  pen.closePath();
}

function moon(pen: Pen, cell: number, orbit: number, inFront: boolean) {
  const depth = Math.sin(orbit);

  if (depth >= 0 !== inFront) return;

  placed(pen, 46 * Math.cos(orbit), 12 * depth, 0, () =>
    fill(pen, shaded(cell, "#fff6d8", "#e88b3a", [-8, 8]), () =>
      pen.arc(0, 0, inFront ? 8.5 : 6.5, 0, turn),
    ),
  );
}

const drawCrown: Draw = (pen, { cell }) =>
  placed(pen, 56, 20, 0.16, () =>
    fill(pen, shaded(cell, "#fff3a0", "#f0a800", [-16, 6]), () =>
      corners(pen, [
        [-17, 6],
        [-20, -13],
        [-9, -5],
        [0, -18],
        [9, -5],
        [20, -13],
        [17, 6],
      ]),
    ),
  );

const drawHeadphones: Draw = (pen, { cell, flex }) => {
  line(pen, shaded(cell, "#ffb45c", "#d9641f", [4, 40]), 6, () =>
    pen.arc(50, 45, 39, Math.PI * 1.03, -0.03 * Math.PI),
  );

  for (const x of [11, 89])
    placed(pen, x, 52, 0, () => {
      pen.scale(1 + 0.35 * flex, 1 + 0.2 * flex);
      fill(pen, shaded(cell, "#ffc255", "#e8641c", [-14, 14, -6, 6]), () =>
        pen.roundRect(-8, -14, 16, 29, 8),
      );
    });
};

function drawGlint(pen: Pen, progress: number) {
  const x = 22 + progress * 56;

  pen.save();
  pen.beginPath();
  pen.arc(40, 57, 10, 0, turn);
  pen.arc(63, 57, 10, 0, turn);
  pen.clip();
  line(pen, "rgba(255, 255, 255, 0.75)", 5, () => {
    pen.moveTo(x + 6, 44);
    pen.lineTo(x - 6, 70);
  });

  pen.restore();
}

const drawGlasses: Draw = (pen, { flex, tone }) => {
  const frame = isDark(tone.middle)
    ? blend(tone.top, "#ffffff", 0.55)
    : blend(tone.low, "#000000", 0.66);

  if (flex > 0) drawGlint(pen, flex);

  line(pen, frame, 3.4, () => {
    pen.arc(40, 57, 11.2, 0, turn);
    pen.moveTo(74.2, 57);
    pen.arc(63, 57, 11.2, 0, turn);
    pen.moveTo(29, 55);
    pen.lineTo(21, 51);
    pen.moveTo(74, 55);
    pen.lineTo(80, 51);
  });
};

const drawAntennae: Draw = (pen, { cell, flex, tone }) => {
  for (const side of sides)
    mirrored(pen, side, () =>
      placed(pen, 60, 22, flex * side * 0.42, () => {
        const tip = 1 + 0.35 * Math.max(0, flex * side);

        line(pen, tone.low, 4.4, () => {
          pen.moveTo(0, 0);
          pen.quadraticCurveTo(2, -14, 12, -18);
        });

        pen.translate(13, -18);
        pen.scale(tip, tip);
        fill(pen, shaded(cell, "#fff0a0", "#f0a020", [-6, 6, -3, 3]), () =>
          pen.arc(0, 0, 6.5, 0, turn),
        );
      }),
    );
};

const drawRing = (pen: Pen, { cell, orbit }: Fit, inFront: boolean) =>
  placed(pen, 50, 70, -0.2, () => {
    line(pen, inFront ? "#ffd977" : "#d59b2c", 6, () =>
      pen.ellipse(0, 0, 46, 12, 0, inFront ? 0 : Math.PI, inFront ? Math.PI : 0),
    );

    moon(pen, cell, orbit, inFront);
  });

const drawCap: Draw = (pen, { cell }) =>
  placed(pen, 48, 27, -0.12, () => {
    fill(pen, shaded(cell, "#7d97ff", "#1c2aa0", [-18, 10]), () => {
      pen.moveTo(-25, 7);
      pen.bezierCurveTo(-25, -24, 25, -24, 25, 7);
      pen.closePath();
    });

    fill(pen, shaded(cell, "#3a4cc8", "#141c70", [2, 12]), () => pen.roundRect(4, 3, 40, 8, 4));
  });

const drawPencil: Draw = (pen, { cell }) =>
  placed(pen, 80, 34, 0.62, () => {
    fill(pen, shaded(cell, "#ffe27a", "#eda514", [0, 0, -5, 5]), () => pen.rect(-5, -20, 10, 34));
    fill(pen, "#ff7d8f", () => pen.roundRect(-5, -28, 10, 9, 3));
    fill(pen, "#f7e2c0", () =>
      corners(pen, [
        [-5, 14],
        [5, 14],
        [0, 25],
      ]),
    );

    fill(pen, black, () =>
      corners(pen, [
        [-2, 20.5],
        [2, 20.5],
        [0, 25],
      ]),
    );
  });

const drawBolt: Draw = (pen, { cell, flex }) => {
  if (flex > 0)
    for (let ray = 0; ray < 8; ray++)
      placed(pen, 82, 22, (ray * turn) / 8 + 0.2, () =>
        line(pen, "#ffe14d", 3 * Math.min(1, flex * 2), () => {
          pen.moveTo(26 + 6 * flex, 0);
          pen.lineTo(26 + 13 * flex, 0);
        }),
      );

  placed(pen, 82, 22, 0.16, () =>
    fill(pen, shaded(cell, "#fffb9c", "#ffb900", [-20, 20]), () =>
      corners(pen, [
        [4, -21],
        [-13, 4],
        [-2, 4],
        [-6, 21],
        [13, -5],
        [2, -5],
      ]),
    ),
  );
};

const drawBeret: Draw = (pen, { cell }) =>
  placed(pen, 44, 21, -0.2, () => {
    line(pen, "#6a52e0", 4.5, () => {
      pen.moveTo(2, -10);
      pen.lineTo(5, -17);
    });

    fill(pen, shaded(cell, "#a594ff", "#3522a8", [-12, 12]), () =>
      pen.ellipse(0, 0, 31, 11.5, 0, 0, turn),
    );
  });

const drawFriedEgg: Draw = (pen, { cell, upright, wobble }) => {
  fill(pen, shaded(cell, "#fffdf2", "#e0cda6", [6, 36, 46, 54]), () => {
    pen.moveTo(24, 27);
    pen.bezierCurveTo(20, 14, 38, 16, 42, 10);
    pen.bezierCurveTo(52, 2, 62, 10, 68, 13);
    pen.bezierCurveTo(82, 14, 80, 27, 72, 29);
    pen.bezierCurveTo(66, 31, 65, 38, 58, 36);
    pen.bezierCurveTo(50, 28, 42, 34, 36, 34);
    pen.bezierCurveTo(29, 35, 26, 32, 24, 27);
  });

  if (upright)
    fill(pen, shaded(cell, "#ffe066", "#ff9500", [10, 28, 46, 56]), () =>
      pen.ellipse(51 - wobble * 14, 19, 11, 8.5, 0, 0, turn),
    );
};

const drawFlower: Draw = (pen, { cell }) =>
  placed(pen, 74, 26, 0, () => {
    for (let petal = 0; petal < 5; petal++)
      placed(pen, 9 * Math.sin((petal * turn) / 5), -9 * Math.cos((petal * turn) / 5), 0, () =>
        fill(pen, lit(cell, petal % 2 === 0 ? "#ff7fc0" : "#ffb3d9", -7, 8), () =>
          pen.arc(0, 0, 7, 0, turn),
        ),
      );

    fill(pen, shaded(cell, "#fff0a0", "#f5b020", [-5, 5]), () => pen.arc(0, 0, 5.6, 0, turn));
  });

const drawSprout: Draw = (pen, { cell, flex }) => {
  line(pen, "#3f9a34", 4.5, () => {
    pen.moveTo(50, 24);
    pen.quadraticCurveTo(51, 12, 50, 6);
  });

  for (const side of sides)
    mirrored(pen, side, () =>
      leaf(pen, cell, 50, 8, -0.25 - flex * 0.7, 25, side === 1 ? "#8ee04a" : "#5fbf3a"),
    );
};

const drawCatEars: Draw = (pen, { cell, flex, tone }) => {
  const paint = shaded(cell, tone.top, tone.low, [6, 48]);

  for (const side of sides)
    mirrored(pen, side, () =>
      placed(pen, 78, 30, Math.max(0, flex * side) * 0.55, () => {
        pen.translate(-78, -30);

        const ear = () =>
          corners(pen, [
            [66, 24],
            [86, 6],
            [90, 34],
          ]);

        line(pen, paint, 7, ear);
        fill(pen, paint, ear);
        fill(pen, "#ffc3b4", () =>
          corners(pen, [
            [75, 22],
            [84, 12],
            [86, 28],
          ]),
        );
      }),
    );
};

const drawStem: Draw = (pen, { cell, flex }) => {
  for (const [angle, side] of [
    [-2.95, -1],
    [-2.3, -1],
    [-0.85, 1],
    [-0.2, 1],
  ] as const)
    leaf(pen, cell, 50, 20, angle - side * flex * 0.45, 22, side === 1 ? "#72cc50" : "#43a83c");

  leaf(pen, cell, 50, 18, 1.35, 15, "#2f8a35");
  line(pen, "#2f8a35", 5, () => {
    pen.moveTo(50, 18);
    pen.quadraticCurveTo(50, 9, 56, 5);
  });
};

const drawScarf: Draw = (pen, { cell, flex, wobble, clock }) => {
  placed(pen, 66, 79, -flex * 1.15 - wobble * 2, () =>
    fill(pen, shaded(cell, "#e83a60", "#a81238", [0, 24]), () => {
      const ripple = Math.sin(clock * 9) * 5 * Math.abs(flex);

      pen.moveTo(-6, -2);
      pen.quadraticCurveTo(-6 + ripple, 10, -6 - ripple, 22);
      pen.lineTo(6 - ripple, 22);
      pen.quadraticCurveTo(6 + ripple, 10, 6, -2);
    }),
  );

  fill(pen, shaded(cell, "#ff8a9e", "#d0204a", [71, 86, 44, 50]), () =>
    pen.roundRect(23, 71, 54, 13, 6.5),
  );
};

const drawBearEars: Draw = (pen, { cell, flex, tone }) => {
  for (const side of sides)
    placed(pen, 50 + 28 * side, 23 - 5 * Math.max(0, flex * side), 0, () => {
      fill(pen, shaded(cell, tone.top, tone.low, [-13, 22]), () => pen.arc(0, 0, 13, 0, turn));
      fill(pen, blend(tone.top, "#ffffff", 0.45), () => pen.arc(0, 0, 6.5, 0, turn));
    });
};

const drawBow: Draw = (pen, { cell }) =>
  placed(pen, 68, 22, 0.3, () => {
    fill(pen, shaded(cell, "#fff09a", "#f0a818", [-12, 12]), () => {
      pen.moveTo(0, 0);
      pen.bezierCurveTo(-8, -14, -22, -14, -20, 0);
      pen.bezierCurveTo(-22, 14, -8, 14, 0, 0);
      pen.bezierCurveTo(8, -14, 22, -14, 20, 0);
      pen.bezierCurveTo(22, 14, 8, 14, 0, 0);
    });

    fill(pen, shaded(cell, "#ffb030", "#c87000", [-5, 5]), () => pen.arc(0, 0, 5.4, 0, turn));
  });

const drawLeaf: Draw = (pen, { cell }) => {
  placed(pen, 56, 24, -0.62, () =>
    fill(pen, shaded(cell, "#c6f77c", "#2c9a3c", [-18, 12, 0, 24]), () => leafShape(pen, 38)),
  );

  line(pen, "#1f7a34", 2.6, () => {
    pen.moveTo(55, 25);
    pen.lineTo(76, 10);
  });
};

const drawFlame: Draw = (pen, { cell, flex, clock }) => {
  const flicker = (offset: number) =>
    Math.sin(clock * 7 + offset) * 2.4 * (1 + Math.max(0, flex) * 1.2);

  for (const [from, to, size] of [
    ["#ff5a1f", "#ffb52e", 1],
    ["#ffd23e", "#fff0a0", 0.58],
  ] as const)
    placed(pen, 50, 32, 0, () => {
      pen.scale(size, size * (1 + 0.35 * flex));
      fill(pen, shaded(cell, from, to, [-38, -4]), () => flameShape(pen, flicker));
    });
};

export const accessories: Readonly<Record<AvatarAccessory, Accessory>> = {
  none: { pivot: [50, 30], tossed: 0, swing: 0 },
  crown: { pivot: [55, 24], tossed: 1, swing: 0.7, onHat: drawCrown },
  headphones: { pivot: [50, 50], tossed: 0.25, swing: 0.3, onHat: drawHeadphones },
  glasses: { pivot: [51, 57], tossed: 0.35, swing: 0.25, onFace: drawGlasses },
  antennae: { pivot: [50, 22], tossed: 0, swing: 0.9, behind: drawAntennae },
  orbit: {
    pivot: [50, 70],
    tossed: 0.2,
    swing: 0.6,
    behind: (pen, fit) => drawRing(pen, fit, false),
    onHat: (pen, fit) => drawRing(pen, fit, true),
  },
  cap: { pivot: [49, 30], tossed: 1, swing: 0.45, onHat: drawCap },
  pencil: { pivot: [80, 40], tossed: 1, swing: 0.7, onHat: drawPencil },
  bolt: { pivot: [82, 24], tossed: 1, swing: 0.8, onHat: drawBolt },
  beret: { pivot: [46, 26], tossed: 1, swing: 0.5, onHat: drawBeret },
  friedEgg: { pivot: [50, 23], tossed: 1, swing: 0.35, onHat: drawFriedEgg },
  flower: { pivot: [74, 26], tossed: 1, swing: 0.8, onHat: drawFlower },
  sprout: { pivot: [50, 20], tossed: 0, swing: 0.9, behind: drawSprout },
  catEars: { pivot: [50, 30], tossed: 0, swing: 0.25, behind: drawCatEars },
  stem: { pivot: [50, 20], tossed: 0, swing: 0.7, onHat: drawStem },
  scarf: { pivot: [60, 76], tossed: 0, swing: 0, onHat: drawScarf },
  bearEars: { pivot: [50, 30], tossed: 0, swing: 0.2, behind: drawBearEars },
  bow: { pivot: [68, 22], tossed: 1, swing: 0.8, onHat: drawBow },
  leaf: { pivot: [55, 25], tossed: 0, swing: 0.9, onHat: drawLeaf },
  flame: { pivot: [50, 30], tossed: 0, swing: 0.6, behind: drawFlame },
};
