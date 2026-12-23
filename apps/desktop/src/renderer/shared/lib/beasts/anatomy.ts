import type { AgentAvatarId } from "@chef/domain";
import {
  BoxGeometry,
  type BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
  OctahedronGeometry,
  TorusGeometry,
} from "three";

import {
  ball,
  blob,
  capsule,
  cord,
  fuse,
  type Point,
  puff,
  rounded,
  spike,
  tube,
  weld,
} from "./geometry";

export type JointKind = "hat" | "puff" | "leg" | "ear" | "wing" | "tail" | "arm" | "tool";

type Side = -1 | 1;

type Outline = "contour" | "stroke";

export interface Part {
  readonly geometry: BufferGeometry;
  readonly layer: number;
  readonly outline: Outline;
}

export interface Joint {
  readonly kind: JointKind;
  readonly side: Side;
  readonly at: Point;
  readonly turn: number;
  readonly parts: Part[];
}

export interface Hat {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface Face {
  readonly x: number;
  readonly y: number;
  readonly gap: number;
}

export interface Anatomy {
  readonly body: BufferGeometry;
  readonly joints: ReadonlyArray<Joint>;
  readonly hat: Hat;
  readonly face: Face;
}

export const layers = {
  heldStroke: 0.1,
  held: 0.2,
  stroke: 0.5,
  body: 1,
  tool: 5,
  toolStroke: 5.6,
  eyes: 6,
  hatBand: 10,
  hatStem: 11,
  hatPuff: 12,
  signs: 30,
} as const;

const strokeRadius = 0.045;
const sides: ReadonlyArray<Side> = [-1, 1];
const sideOf = (x: number): Side => (x < 0 ? -1 : 1);

type Hold = (geometry: BufferGeometry, outline?: Outline) => void;

const utensils = {
  pan: (hold: Hold) => {
    hold(capsule(0.085, 0.5).translate(0, 0.2, 0));
    hold(blob(0.62, 0.62, 0.14, 2.4).translate(0, 1.15, 0));
  },
  fork: (hold: Hold) =>
    hold(
      fuse(
        capsule(0.07, 0.8).translate(0, 0.3, 0),
        blob(0.22, 0.16, 0.08, 3).translate(0, 0.85, 0),
        ...[-0.15, 0, 0.15].map((x) => capsule(0.05, 0.3).translate(x, 1.07, 0)),
      ),
    ),
  ladle: (hold: Hold) => {
    hold(capsule(0.07, 1).translate(0, 0.4, 0));
    hold(blob(0.33, 0.28, 0.28, 2.2).translate(0.12, 1.15, 0));
  },
  spoon: (hold: Hold) =>
    hold(fuse(capsule(0.075, 0.85).translate(0, 0.3, 0), blob(0.24, 0.32, 0.1).translate(0, 1, 0))),
  whisk: (hold: Hold) => {
    for (const width of [1, 0.3])
      hold(
        tube(
          [
            [0, 0.5, 0],
            [0.26 * width, 0.85, 0],
            [0.36 * width, 1.15, 0],
            [0, 1.5, 0],
            [-0.36 * width, 1.15, 0],
            [-0.26 * width, 0.85, 0],
          ],
          0.035,
          true,
        ),
        "stroke",
      );

    hold(capsule(0.1, 0.5).translate(0, 0.25, 0));
  },
  spatula: (hold: Hold) => {
    hold(capsule(0.075, 0.6).translate(0, 0.2, 0));
    hold(rounded(new BoxGeometry(0.4, 0.5, 0.05), 0.07).translate(0, 0.95, 0));
  },
} as const;

type Utensil = keyof typeof utensils;

class Sketch {
  readonly joints: Joint[] = [];
  body: BufferGeometry = ball(1);
  hat: Hat = { x: 0, y: 0, scale: 1 };
  face: Face = { x: 0, y: 0, gap: 0.24 };

  joint(kind: JointKind, side: Side, at: Point, turn = 0): Joint {
    const joint: Joint = { kind, side, at, turn, parts: [] };

    this.joints.push(joint);

    return joint;
  }

  draw(
    joint: Joint,
    geometry: BufferGeometry,
    layer: number = layers.body,
    outline: Outline = "contour",
  ) {
    joint.parts.push({ geometry: weld(geometry), layer, outline });
  }

  look(y: number, gap: number, x = 0) {
    this.face = { x, y, gap };
  }

  foot(x: number, y: number, z: number, radius = 0.2, length = 0.22) {
    this.draw(
      this.joint("leg", sideOf(x), [x, y, z]),
      capsule(radius, length).translate(0, -length / 2 - 0.05, 0),
    );
  }

  strokes(kind: JointKind, side: Side, at: Point, ...lines: ReadonlyArray<Point>[]) {
    const joint = this.joint(kind, side, at);

    for (const line of lines) this.draw(joint, cord(line, strokeRadius), layers.stroke, "stroke");
  }

  ear(side: Side, x: number, y: number, shape: BufferGeometry, lean: number) {
    this.draw(this.joint("ear", side, [side * x, y, 0]), shape.rotateZ(-side * lean));
  }

  stalk(side: Side, at: Point, points: ReadonlyArray<Point>, radius: number) {
    const joint = this.joint("ear", side, at);

    this.draw(joint, tube(points, strokeRadius), layers.stroke, "stroke");
    this.draw(joint, ball(radius).translate(...points.at(-1)!));
  }

  wing(side: Side, x: number, y: number, shape: BufferGeometry) {
    this.draw(this.joint("wing", side, [side * x, y, -0.3]), shape);
  }

  tail(at: Point, shape: BufferGeometry) {
    this.draw(this.joint("tail", 1, at), shape);
  }

  arm(
    side: Side,
    at: Point,
    points: ReadonlyArray<Point>,
    {
      utensil,
      claw = false,
      radius = 0.09,
    }: { utensil?: Utensil; claw?: boolean; radius?: number } = {},
  ) {
    const joint = this.joint("arm", side, at);
    const [x, y, z] = points.at(-1)!;

    if (utensil) {
      const scale = utensil === "whisk" ? 0.74 : 0.64;

      utensils[utensil]((shape, outline = "contour") =>
        this.draw(
          joint,
          shape
            .scale(scale, scale, scale)
            .rotateZ(side * -0.12)
            .translate(x, y - 0.05, 0),
          outline === "stroke" ? layers.heldStroke : layers.held,
          outline,
        ),
      );
    }

    this.draw(joint, cord(points, radius));

    if (claw)
      this.draw(
        joint,
        fuse(
          spike(0.17, 0.26)
            .rotateZ(0.5)
            .translate(x - 0.05, y - 0.02, 0),
          spike(0.17, 0.26)
            .rotateZ(-0.5)
            .translate(x + 0.05, y - 0.02, 0),
          ball(0.17).translate(x, y, z),
        ),
      );
  }

  tool(utensil: Utensil, x: number, y: number, turn: number, scale: number) {
    const joint = this.joint("tool", sideOf(x), [x, y, 0.2], turn);

    utensils[utensil]((shape, outline = "contour") =>
      this.draw(
        joint,
        shape.scale(scale, scale, scale),
        outline === "stroke" ? layers.toolStroke : layers.tool,
        outline,
      ),
    );
  }

  toque(kind: "classic" | "tall" | "double", y: number, scale: number, x = 0) {
    this.hat = { x, y, scale };
    const hat = this.joint("hat", 1, [0, 0, 0]);
    const top = this.joint("puff", 1, [0, 0.2, 0]);

    const band = (radius: number, height: number) =>
      this.draw(
        hat,
        new CylinderGeometry(radius * 1.03, radius, height, 40).translate(0, height / 2, 0),
        layers.hatBand,
      );

    if (kind === "classic") {
      band(0.6, 0.36);
      this.draw(top, puff(0.86, 0.5, 6, 0.13).translate(0, 0.36, 0), layers.hatPuff);
    } else if (kind === "tall") {
      band(0.56, 0.3);
      this.draw(
        top,
        new CylinderGeometry(0.68, 0.55, 0.78, 48).translate(0, 0.38, 0),
        layers.hatStem,
      );

      this.draw(top, puff(0.79, 0.3, 8, 0.09).translate(0, 0.78, 0), layers.hatPuff);
    } else {
      band(0.56, 0.3);
      this.draw(
        top,
        fuse(
          puff(0.84, 0.36, 7, 0.11).translate(0, 0.24, 0),
          puff(0.6, 0.34, 5, 0.12).translate(0, 0.66, 0),
        ),
        layers.hatPuff,
      );
    }
  }
}

const box = (width: number, height: number, depth: number) => new BoxGeometry(width, height, depth);

const raisedArm = (side: Side): ReadonlyArray<Point> => [
  [0, 0, 0],
  [side * 0.34, 0.2, 0],
  [side * 0.46, 0.52, 0],
];

const drawings: Readonly<Record<AgentAvatarId, (sketch: Sketch) => void>> = {
  chef: (s) => {
    s.body = rounded(box(1.7, 1.35, 1.3));

    for (const side of sides) for (const z of [0.4, -0.4]) s.foot(side * 0.55, -0.7, z);

    s.tail(
      [0.84, 0.1, -0.3],
      cord(
        [
          [0, 0, 0],
          [0.31, 0.1, 0],
          [0.36, 0.4, 0],
          [0.24, 0.56, 0],
        ],
        0.07,
      ),
    );

    s.look(0, 0.28);
    s.toque("classic", 0.68, 0.9);
  },
  fox: (s) => {
    s.body = rounded(new OctahedronGeometry(1.3).rotateY(Math.PI / 4));

    for (const side of sides) s.ear(side, 0.6, 0.52, spike(0.17, 0.4), 0.6);
    s.look(0.2, 0.24);
    s.toque("tall", 0.7, 0.74);
  },
  pup: (s) => {
    s.body = rounded(box(2.3, 0.95, 1));

    for (const x of [-0.85, -0.28, 0.28, 0.85]) s.foot(x, -0.5, 0.28, 0.15, 0.16);

    for (const side of sides) s.ear(side, 0.92, 0.44, spike(0.12, 0.28), 0.3);
    s.look(0, 0.24);
    s.toque("classic", 0.48, 0.88);
    s.tool("pan", 1.35, 0.1, -0.6, 0.62);
  },
  alien: (s) => {
    s.body = ball(1);
    s.foot(-0.55, -0.84, 0.2, 0.15, 0.28);
    s.foot(0, -0.84, 0.45, 0.15, 0.28);
    s.foot(0.55, -0.84, 0.2, 0.15, 0.28);

    for (const side of sides)
      s.stalk(
        side,
        [side * 0.62, 0.7, 0],
        [
          [0, 0, 0],
          [side * 0.22, 0.3, 0],
          [side * 0.36, 0.5, 0],
        ],
        0.14,
      );

    s.look(0, 0.24);
    s.toque("classic", 0.82, 0.8);
  },
  spider: (s) => {
    s.body = rounded(new ConeGeometry(1.15, 1.5, 4).rotateY(Math.PI / 4));

    for (const side of sides)
      for (const pair of [0, 1, 2])
        s.strokes(
          "leg",
          side,
          [side * 0.6, -0.45, 0.3 - pair * 0.3],
          [
            [0, 0, 0],
            [side * (0.4 + pair * 0.1), 0.33 + pair * 0.16, 0],
            [side * (0.68 + pair * 0.12), 0.05 + pair * 0.1, 0],
            [side * (0.76 + pair * 0.14), -0.5 + pair * 0.12, 0],
          ],
        );

    s.look(-0.34, 0.22);
    s.toque("tall", 0.22, 0.66);
  },
  turtle: (s) => {
    s.body = blob(1.15, 1, 1, 2.2, (point) => {
      if (point.y < -0.25) point.y = -0.25 + (point.y + 0.25) * 0.12;
    });

    for (const side of sides) {
      s.foot(side * 0.66, -0.36, 0.35, 0.21, 0.12);
      s.foot(side * 0.8, -0.36, -0.35, 0.21, 0.12);
    }

    s.tail([0.95, -0.1, -0.1], blob(0.36, 0.22, 0.2).translate(0.36, 0, 0));
    s.look(0.22, 0.24);
    s.toque("double", 0.86, 0.68);
  },
  cat: (s) => {
    s.body = new CylinderGeometry(0.85, 0.85, 1.5, 48);

    for (const side of sides) {
      s.ear(side, 0.6, 0.7, spike(0.2, 0.3), 0.12);
      s.foot(side * 0.42, -0.72, 0.2, 0.19, 0.06);
    }

    s.tail(
      [0.8, -0.45, -0.2],
      cord(
        [
          [0, 0, 0],
          [0.42, 0.02, 0],
          [0.52, 0.45, 0],
          [0.3, 0.74, 0],
        ],
        0.1,
      ),
    );

    s.look(0, 0.24);
    s.toque("classic", 0.75, 0.56);
    s.tool("fork", -1.12, -0.45, 0.14, 0.85);
  },
  moth: (s) => {
    s.body = rounded(new CylinderGeometry(0.95, 0.95, 1.5, 3).rotateY(Math.PI));

    for (const side of sides)
      s.wing(
        side,
        0.55,
        0.1,
        fuse(
          blob(0.62, 0.5, 0.06, 2.3, (point) => {
            point.y += point.x * side * 0.35;
          }).translate(side * 0.6, 0.12, 0),
          blob(0.4, 0.34, 0.06).translate(side * 0.45, -0.55, 0),
        ),
      );

    s.look(0, 0.24);
    s.toque("classic", 0.75, 0.78);
  },
  squid: (s) => {
    s.body = fuse(
      new ConeGeometry(0.95, 1.8, 48),
      new TorusGeometry(0.93, 0.06, 8, 40).rotateX(Math.PI / 2).translate(0, -0.88, 0),
    );

    for (const x of [-0.6, -0.2, 0.2, 0.6])
      s.strokes(
        "leg",
        sideOf(x),
        [x, -0.9, 0.3],
        [
          [0, 0, 0],
          [0.07, -0.18, 0],
          [-0.05, -0.36, 0],
          [0.06, -0.52, 0],
        ],
      );

    s.look(-0.45, 0.22);
    s.toque("tall", 0.28, 0.68);
    s.tool("ladle", 0.98, -0.42, -0.2, 0.85);
  },
  imp: (s) => {
    s.body = rounded(new IcosahedronGeometry(1));

    for (const side of sides) s.foot(side * 0.36, -0.88, 0.1, 0.15, 0.16);
    s.arm(1, [0.8, 0.1, 0], raisedArm(1));
    s.arm(-1, [-0.8, 0.1, 0], raisedArm(-1), { utensil: "spoon" });
    s.look(0, 0.24);
    s.toque("classic", 0.8, 0.8);
  },
  chick: (s) => {
    s.body = blob(0.85, 1, 0.85, 2, (point) => {
      const taper = 1 - 0.14 * point.y;

      point.x *= taper;
      point.z *= taper;
    });

    for (const side of sides) {
      s.strokes(
        "leg",
        side,
        [side * 0.3, -0.88, 0],
        [
          [0, 0, 0],
          [side * 0.02, -0.37, 0],
        ],
        [
          [-0.18, -0.42, 0.22],
          [0, -0.37, 0],
          [0.2, -0.42, 0.22],
        ],
      );

      s.wing(
        side,
        0.78,
        0.18,
        blob(0.17, 0.4, 0.3)
          .rotateZ(side * 0.35)
          .translate(side * 0.1, -0.32, 0),
      );
    }

    s.look(0.08, 0.24);
    s.toque("double", 0.78, 0.78);
  },
  rabbit: (s) => {
    s.body = rounded(new DodecahedronGeometry(1));

    for (const side of sides) {
      s.ear(side, 0.62, 0.62, blob(0.18, 0.52, 0.12).translate(0, 0.42, 0), 0.38);
      s.foot(side * 0.4, -0.88, 0.15, 0.2, 0.06);
    }

    s.look(0, 0.24);
    s.toque("classic", 0.84, 0.72);
  },
  snail: (s) => {
    s.body = fuse(
      blob(1.35, 0.24, 0.5, 2.6).translate(0.05, -0.86, 0),
      ball(0.92).translate(0.2, -0.08, 0),
      capsule(0.27, 0.5).rotateZ(0.3).translate(-1, -0.55, 0.1),
    );

    for (const side of sides)
      s.stalk(
        side,
        [-1.06 + side * 0.13, -0.18, 0],
        [
          [0, 0, 0],
          [side * 0.06 - 0.06, 0.25, 0],
          [side * 0.1 - 0.1, 0.46, 0],
        ],
        0.11,
      );

    s.look(-0.08, 0.24, 0.16);
    s.toque("classic", 0.66, 0.72, 0.2);
  },
  crab: (s) => {
    s.body = blob(1.2, 0.72, 0.8, 2.3);

    for (const side of sides) {
      for (const pair of [0, 1, 2])
        s.strokes(
          "leg",
          side,
          [side * (0.5 + pair * 0.25), -0.5 + pair * 0.1, 0.2],
          [
            [0, 0, 0],
            [side * 0.22, -0.2, 0],
            [side * 0.2, -0.52, 0],
          ],
        );

      s.arm(
        side,
        [side, 0.1, 0],
        [
          [0, 0, 0],
          [side * 0.4, 0.1, 0],
          [side * 0.5, 0.4, 0],
        ],
        side < 0 ? { claw: true, utensil: "whisk" } : { claw: true },
      );
    }

    s.look(0.02, 0.28);
    s.toque("classic", 0.58, 0.82);
  },
  whale: (s) => {
    s.body = blob(1.25, 0.88, 0.85, 2.2, (point) => {
      const rear = Math.max(0, point.x / 1.25) ** 2;

      point.y = point.y * (1 - 0.45 * rear) + 0.3 * rear;
    });

    s.tail(
      [1.12, 0.28, 0],
      fuse(
        capsule(0.15, 0.3).rotateZ(-0.7).translate(0.12, 0.14, 0),
        blob(0.36, 0.15, 0.12).rotateZ(0.5).translate(0.48, 0.52, 0),
        blob(0.32, 0.15, 0.12).rotateZ(1.9).translate(0.14, 0.56, 0),
      ),
    );

    for (const side of sides)
      s.wing(
        side,
        side < 0 ? 0.55 : 0.35,
        -0.62,
        blob(0.2, 0.36, 0.12)
          .rotateZ(side * 0.5)
          .translate(side * 0.1, -0.2, 0),
      );

    s.look(0.05, 0.26, -0.3);
    s.toque("double", 0.74, 0.74, -0.2);
  },
  hedgehog: (s) => {
    s.body = blob(1.05, 0.85, 0.9, 2.2, (point) => {
      if (point.y < -0.3) point.y = -0.3 + (point.y + 0.3) * 0.3;
    });

    for (let index = 0; index < 9; index++) {
      const angle = -0.12 + (index / 8) * (Math.PI + 0.24);

      if (Math.abs(angle - Math.PI / 2) < 0.5) continue;
      s.draw(
        s.joint("ear", sideOf(Math.cos(angle)), [
          Math.cos(angle) * 0.96,
          Math.sin(angle) * 0.76,
          0,
        ]),
        spike(0.17, 0.26).rotateZ(angle - Math.PI / 2),
      );
    }

    for (const side of sides) s.foot(side * 0.45, -0.4, 0.3, 0.18, 0.12);
    s.look(0.08, 0.25);
    s.toque("classic", 0.74, 0.7);
  },
  snake: (s) => {
    s.body = fuse(
      new TorusGeometry(0.78, 0.3, 16, 40).rotateX(Math.PI / 2).translate(0, -0.95, 0),
      blob(0.7, 0.3, 0.7, 2.4).translate(0, -0.95, 0),
      new TorusGeometry(0.5, 0.28, 16, 40).rotateX(Math.PI / 2).translate(0.05, -0.48, 0),
      blob(0.5, 0.27, 0.5, 2.4).translate(0.05, -0.48, 0),
      blob(0.68, 0.56, 0.6, 2.3).translate(-0.05, 0.2, 0),
    );

    s.tail(
      [0.95, -1, 0],
      cord(
        [
          [0, 0, 0],
          [0.34, 0.04, 0],
          [0.5, 0.3, 0],
        ],
        0.12,
      ),
    );

    s.look(0.22, 0.24, -0.05);
    s.toque("tall", 0.62, 0.74, -0.05);
  },
  elephant: (s) => {
    s.body = rounded(box(1.25, 1.2, 1), 0.22);

    for (const side of sides) {
      s.wing(side, 0.72, 0.25, blob(0.48, 0.56, 0.1, 2.2).translate(side * 0.36, 0, 0));
      s.foot(side * 0.4, -0.74, 0.15, 0.24, 0.14);
    }

    s.arm(
      -1,
      [-0.5, -0.5, 0],
      [
        [0, 0, 0],
        [-0.45, -0.2, 0],
        [-0.98, -0.14, 0],
        [-1.2, 0.16, 0],
      ],
      { utensil: "whisk", radius: 0.15 },
    );

    s.look(0.12, 0.26);
    s.toque("classic", 0.72, 0.74);
  },
  bull: (s) => {
    s.body = blob(1.05, 0.95, 0.85, 2.8, (point) => {
      point.x *= 1 + 0.2 * point.y;
    });

    for (const side of sides) {
      s.draw(
        s.joint("ear", side, [side * 0.95, 0.5, 0]),
        fuse(
          cord(
            [
              [0, 0, 0],
              [side * 0.22, 0, 0],
              [side * 0.4, 0.12, 0],
            ],
            0.15,
          ),
          spike(0.15, 0.3)
            .rotateZ(-side * 0.12)
            .translate(side * 0.42, 0.1, 0),
        ),
      );

      s.foot(side * 0.5, -0.86, 0.15, 0.2, 0.12);
    }

    s.tail(
      [0.8, -0.4, -0.3],
      cord(
        [
          [0, 0, 0],
          [0.4, 0.02, 0],
          [0.62, -0.3, 0],
        ],
        0.07,
      ),
    );

    s.look(-0.02, 0.27);
    s.toque("tall", 0.8, 0.72);
  },
  bat: (s) => {
    s.body = ball(0.88);

    const feather = (side: Side, length: number, y: number, angle: number) =>
      blob(length, 0.2, 0.08, 2, (point) => {
        point.y *= 1 - Math.max(0, (point.x * side) / length) * 0.75;
      })
        .rotateZ(side * angle)
        .translate(side * length * 0.78, y, 0);

    for (const side of sides) {
      s.wing(
        side,
        0.72,
        0.05,
        fuse(
          feather(side, 0.62, 0.3, 0.55),
          feather(side, 0.6, 0.04, 0.1),
          feather(side, 0.44, -0.2, -0.4),
        ),
      );

      s.ear(side, 0.55, 0.58, spike(0.2, 0.3), 0.35);
      s.strokes(
        "leg",
        side,
        [side * 0.25, -0.84, 0],
        [
          [0, 0, 0],
          [0, -0.24, 0],
        ],
      );
    }

    s.look(0, 0.24);
    s.toque("classic", 0.72, 0.62);
  },
  dino: (s) => {
    s.body = blob(0.88, 1.1, 0.8, 2.3, (point) => {
      point.x *= 1 - 0.12 * point.y;
    });

    const plates: ReadonlyArray<readonly [number, number, number]> = [
      [0.66, 0.7, -1],
      [0.9, 0.3, -1.28],
      [0.98, -0.12, -1.56],
    ];

    for (const [x, y, lean] of plates)
      s.draw(s.joint("ear", 1, [x, y, -0.05]), spike(0.2, 0.24).rotateZ(lean));

    s.tail(
      [0.7, -0.72, -0.1],
      blob(0.62, 0.28, 0.24, 2, (point) => {
        const reach = (point.x / 0.62 + 1) / 2;

        point.y = point.y * (1.1 - reach * 0.95) + reach * reach * 0.3;
      }).translate(0.45, 0, 0),
    );

    for (const side of sides) s.foot(side * 0.4, -0.98, 0.15, 0.22, 0.1);
    s.arm(
      -1,
      [-0.8, -0.1, 0],
      [
        [0, 0, 0],
        [-0.3, -0.02, 0],
        [-0.42, 0.18, 0],
      ],
      { utensil: "spatula" },
    );

    s.look(0.2, 0.23);
    s.toque("classic", 0.96, 0.68);
  },
  caterpillar: (s) => {
    s.body = fuse(
      ball(0.82).translate(-0.62, 0.06, 0),
      ball(0.6).translate(0.45, -0.2, 0),
      ball(0.46).translate(1.22, -0.34, 0),
    );

    const feet: ReadonlyArray<readonly [number, number]> = [
      [-0.9, -0.62],
      [-0.35, -0.66],
      [0.3, -0.7],
      [0.65, -0.68],
      [1.2, -0.7],
    ];

    for (const [x, y] of feet) s.foot(x, y, 0.1, 0.13, 0.12);

    for (const side of sides)
      s.stalk(
        side,
        [-0.62 + side * 0.5, 0.62, 0],
        [
          [0, 0, 0],
          [side * 0.16, 0.25, 0],
          [side * 0.3, 0.4, 0],
        ],
        0.11,
      );

    s.look(0.06, 0.24, -0.62);
    s.toque("classic", 0.72, 0.68, -0.62);
  },
  sheep: (s) => {
    const curls = Array.from({ length: 10 }, (_, index) => {
      const angle = (index / 10) * Math.PI * 2 + 0.3;

      return ball(0.33).translate(Math.cos(angle) * 0.92, Math.sin(angle) * 0.66, 0);
    });

    s.body = fuse(blob(0.95, 0.7, 0.7), ...curls);

    for (const side of sides) {
      s.foot(side * 0.32, -0.84, 0.2, 0.13, 0.3);
      s.foot(side * 0.68, -0.76, -0.2, 0.13, 0.3);
      s.wing(
        side,
        1.08,
        0.22,
        blob(0.3, 0.14, 0.1)
          .rotateZ(-side * 0.5)
          .translate(side * 0.22, -0.08, 0),
      );
    }

    s.look(-0.02, 0.25);
    s.toque("double", 0.76, 0.74);
  },
  octopus: (s) => {
    s.body = fuse(blob(0.92, 0.92, 0.85, 2.1), blob(0.88, 0.42, 0.45, 2.6).translate(0, -0.72, 0));

    for (const x of [-0.78, -0.3, 0.3, 0.78]) {
      const side = sideOf(x);
      const inner = Math.abs(x) < 0.5 ? 1 : 0;

      s.draw(
        s.joint("leg", side, [x * 0.8, -0.62 - 0.14 * inner, 0.1]),
        cord(
          [
            [0, 0, 0],
            [x * 0.3, -0.36, 0],
            [x * 0.75 + side * 0.1, -0.46 - 0.08 * inner, 0],
            [x * 0.95 + side * 0.16, -0.26 - 0.12 * inner, 0],
          ],
          0.15,
        ),
      );
    }

    for (const side of sides)
      s.arm(
        side,
        [side * 0.78, 0.1, 0],
        [
          [0, 0, 0],
          [side * 0.36, 0.06, 0],
          [side * 0.5, 0.38, 0],
        ],
        side > 0 ? { utensil: "ladle", radius: 0.13 } : { radius: 0.13 },
      );

    s.look(0.1, 0.26);
    s.toque("classic", 0.76, 0.8);
  },
};

const known = new Map<AgentAvatarId, Anatomy>();

export function anatomyOf(id: AgentAvatarId): Anatomy {
  const seen = known.get(id);

  if (seen) return seen;
  const sketch = new Sketch();

  drawings[id](sketch);
  const anatomy = {
    body: weld(sketch.body),
    joints: sketch.joints,
    hat: sketch.hat,
    face: sketch.face,
  };

  known.set(id, anatomy);

  return anatomy;
}
