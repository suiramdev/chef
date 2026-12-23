import type { AgentAvatarId } from "@chef/domain";
import {
  Box3,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  NoBlending,
  Quaternion,
  Raycaster,
  ShaderMaterial,
  Vector3,
} from "three";

import { type Anatomy, anatomyOf, type Joint, type JointKind, layers } from "./anatomy";
import { cast, type Gaze } from "./cast";
import { ball, blob, cord, fuse, weld } from "./geometry";
import { type AgentMood, lasting, reaction } from "./moods";
import { type Eyes, type MoveName, moves, type Pose, rest, type Sign, smooth, wave } from "./moves";

type Mark = readonly [width: number, height: number, tilt: number];

const gazes: Readonly<Record<Gaze, readonly [Mark, Mark]>> = {
  lean: [
    [0.095, 0.2, -0.2],
    [0.095, 0.2, -0.2],
  ],
  wink: [
    [0.1, 0.19, -0.12],
    [0.17, 0.05, -0.1],
  ],
  angry: [
    [0.075, 0.17, 0.5],
    [0.075, 0.17, -0.5],
  ],
  round: [
    [0.17, 0.18, 0],
    [0.17, 0.18, 0],
  ],
  odd: [
    [0.105, 0.19, 0.06],
    [0.085, 0.085, 0],
  ],
  sly: [
    [0.14, 0.06, -0.3],
    [0.14, 0.06, 0.3],
  ],
  wide: [
    [0.13, 0.26, -0.16],
    [0.13, 0.26, -0.16],
  ],
  sleepy: [
    [0.15, 0.06, -0.08],
    [0.15, 0.06, -0.08],
  ],
};

const strokeRadius = 0.045;

const mark = ([width, height, tilt]: Mark) =>
  weld(blob(width, height, 0.02, 2.6, undefined, 7).rotateZ(tilt));

const drawnEyes: Readonly<Record<Exclude<Eyes, "own">, (eye: 0 | 1) => BufferGeometry>> = {
  big: () => mark([0.17, 0.22, 0]),
  tight: (eye) => mark([0.07, 0.17, eye === 0 ? 0.62 : -0.62]),
  happy: () =>
    cord(
      [
        [-0.13, -0.06, 0],
        [-0.06, 0.06, 0],
        [0.06, 0.06, 0],
        [0.13, -0.06, 0],
      ],
      strokeRadius,
    ),
  closed: () =>
    cord(
      [
        [-0.13, 0.03, 0],
        [-0.05, -0.04, 0],
        [0.05, -0.04, 0],
        [0.13, 0.03, 0],
      ],
      strokeRadius,
    ),
  crossed: () =>
    fuse(
      cord(
        [
          [-0.1, -0.1, 0],
          [0.1, 0.1, 0],
        ],
        strokeRadius,
      ),
      cord(
        [
          [-0.1, 0.1, 0],
          [0.1, -0.1, 0],
        ],
        strokeRadius,
      ),
    ),
};

const blinking: ReadonlySet<Eyes> = new Set(["own", "big", "tight"]);
const spread: ReadonlySet<Eyes> = new Set(["big", "happy", "closed", "crossed"]);
const shapes = new Map<string, BufferGeometry>();

function shared(key: string, draw: () => BufferGeometry): BufferGeometry {
  const seen = shapes.get(key);

  if (seen) return seen;
  const shape = draw();

  shapes.set(key, shape);

  return shape;
}

const eyeShape = (eyes: Eyes, gaze: Gaze, eye: 0 | 1) =>
  eyes === "own"
    ? shared(`${gaze}-${eye}`, () => mark(gazes[gaze][eye]))
    : shared(`${eyes}-${eye}`, () => drawnEyes[eyes](eye));

const signShapes: Readonly<Record<Sign, { count: number; shape: () => BufferGeometry }>> = {
  dots: { count: 3, shape: () => ball(0.1) },
  badge: { count: 1, shape: () => ball(0.19) },
  snore: {
    count: 3,
    shape: () =>
      fuse(
        cord(
          [
            [-0.12, 0.13, 0],
            [0.12, 0.13, 0],
          ],
          0.038,
        ),
        cord(
          [
            [0.12, 0.13, 0],
            [-0.12, -0.13, 0],
          ],
          0.038,
        ),
        cord(
          [
            [-0.12, -0.13, 0],
            [0.12, -0.13, 0],
          ],
          0.038,
        ),
      ),
  },
  rays: {
    count: 7,
    shape: () =>
      cord(
        [
          [0, 0, 0],
          [0, 0.22, 0],
        ],
        strokeRadius,
      ),
  },
};

const badgeColor = "#1f8fee";

const grownVertex = `
uniform float grow;

void main() {
  vec4 place = modelViewMatrix * vec4(position, 1.0);
  place.xyz += normalize(normalMatrix * normal) * grow;
  gl_Position = projectionMatrix * place;
}`;

const inkFragment = `
uniform vec3 ink;

void main() {
  gl_FragColor = vec4(ink, 1.0);
  #include <colorspace_fragment>
}`;

const plainVertex = `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const holeFragment = `
void main() {
  gl_FragColor = vec4(0.0);
}`;

const inkMaterial = (ink: { value: Color }, grow: { value: number }) =>
  new ShaderMaterial({
    uniforms: { ink, grow },
    vertexShader: grownVertex,
    fragmentShader: inkFragment,
    side: DoubleSide,
    transparent: true,
    depthTest: false,
  });

const holeMaterial = new ShaderMaterial({
  vertexShader: plainVertex,
  fragmentShader: holeFragment,
  side: DoubleSide,
  transparent: true,
  depthTest: false,
  blending: NoBlending,
});

const badgeMaterial = new MeshBasicMaterial({
  color: badgeColor,
  transparent: true,
  depthTest: false,
});

const probeMaterial = new MeshBasicMaterial({ side: DoubleSide });

function layered(geometry: BufferGeometry, material: Material, layer: number): Mesh {
  const mesh = new Mesh(geometry, material);

  mesh.renderOrder = layer;
  mesh.frustumCulled = false;

  return mesh;
}

interface Frame {
  readonly center: Vector3;
  readonly size: number;
  readonly floor: number;
}

const frames = new Map<AgentAvatarId, Frame>();
const cellSize = 0.06;
const forward = new Vector3(0, 0, 1);

interface Spot {
  readonly depth: number;
  readonly normal: Vector3;
}

const spring = { stiffness: 210, damping: 11, substeps: 3 } as const;
const liveliness = 1.1;
const blendSeconds = 0.22;
const napAfterSeconds = 180;
const treatEvery = 6;

const loose = ["hatRoll", "hatStretch", "tail", "ear", "arm", "tool", "wing"] as const;

const unscaled: ReadonlySet<keyof Pose> = new Set([
  "yaw",
  "gazeX",
  "gazeY",
  "blink",
  "size",
  "step",
  "burst",
  "spin",
  "hatSpin",
]);

const immediate: ReadonlySet<keyof Pose> = new Set(["size", "burst", "step", "spin", "hatSpin"]);

const poseKeys = Object.keys(rest).filter((key): key is keyof Pose => key in rest);

export class Beast {
  readonly group = new Group();
  readonly frame: Frame;
  private readonly root = new Group();
  private readonly body = new Group();
  private readonly signs = new Group();
  private readonly hat = new Group();
  private readonly puff = new Group();
  private readonly limbs: Array<{ joint: Joint; group: Group }> = [];
  private readonly eyes: readonly [Mesh, Mesh];
  private readonly probe: Mesh;
  private readonly spots = new Map<string, Spot>();
  private readonly anatomy: Anatomy;
  private readonly gaze: Gaze;
  private readonly ink = { value: new Color() };
  private readonly outline = { value: 0 };
  private readonly stroke = { value: 0 };
  private readonly contour = inkMaterial(this.ink, this.outline);
  private readonly line = inkMaterial(this.ink, this.stroke);
  private readonly springs = new Map<keyof Pose, { value: number; velocity: number }>();
  private pose: Pose = { ...rest };
  private from: Pose = { ...rest };
  private blend = 1;
  private move: MoveName;
  private next: MoveName | null = null;
  private startedAt: number;
  private restingSince: number;
  private wornEyes: Eyes = "own";
  private shownSign: Sign | undefined;

  constructor(
    readonly id: AgentAvatarId,
    private mood: AgentMood,
    now: number,
  ) {
    this.anatomy = anatomyOf(id);
    this.gaze = cast[id].gaze;
    this.restingSince = now;
    this.move = lasting[mood];
    this.startedAt = moves[this.move].loops ? now : now - moves[this.move].length;
    this.group.add(this.root, this.signs);
    this.root.add(this.body);
    this.body.add(
      layered(this.anatomy.body, this.contour, layers.body),
      layered(this.anatomy.body, holeMaterial, layers.body + 0.5),
      this.hat,
    );

    this.hat.add(this.puff);

    for (const joint of this.anatomy.joints) this.attach(joint);
    this.hat.scale.setScalar(this.anatomy.hat.scale);
    this.eyes = [
      layered(eyeShape("own", this.gaze, 0), this.line, layers.eyes),
      layered(eyeShape("own", this.gaze, 1), this.line, layers.eyes),
    ];

    this.body.add(...this.eyes);
    this.probe = new Mesh(this.anatomy.body, probeMaterial);
    this.frame = this.measure();
  }

  get resting(): boolean {
    return this.move === "idle" || this.move === "sleep";
  }

  feel(mood: AgentMood, now: number) {
    if (mood === this.mood) return;
    const first = reaction(this.mood, mood);

    this.mood = mood;
    this.restingSince = now;

    if (first) this.perform(first, lasting[mood], now);
    else this.perform(lasting[mood], null, now);
  }

  greet(now: number) {
    if (!this.resting) return;
    this.restingSince = now;
    this.perform("greet", "idle", now);
  }

  arrive(now: number) {
    this.perform("arrive", lasting[this.mood], now);
    this.blend = 1;
  }

  tint(color: string, weight: { outline: number; stroke: number }) {
    this.ink.value.set(color);
    this.outline.value = weight.outline;
    this.stroke.value = weight.stroke;
  }

  advance(now: number, elapsed: number, small: boolean) {
    const time = this.timeAt(now);
    const move = moves[this.move];
    const target = { ...rest, ...move.at(time) };

    this.blend = Math.min(1, this.blend + elapsed / blendSeconds);
    const mix = smooth(this.blend);

    for (const key of poseKeys) {
      const value = unscaled.has(key)
        ? target[key]
        : rest[key] + (target[key] - rest[key]) * liveliness;

      this.pose[key] = immediate.has(key) ? value : this.from[key] + (value - this.from[key]) * mix;
    }

    this.wear(move.eyes?.(time) ?? "own");
    this.settle(this.sprung(elapsed), small);
    this.signal(move.sign, time);
  }

  dispose() {
    this.contour.dispose();
    this.line.dispose();
  }

  private attach(joint: Joint) {
    const group = this.groupOf(joint.kind);

    group.position.set(...joint.at);

    for (const { geometry, layer, outline } of joint.parts)
      if (outline === "stroke") group.add(layered(geometry, this.line, layer));
      else
        group.add(
          layered(geometry, this.contour, layer),
          layered(geometry, holeMaterial, layer + (layer === layers.body ? 0.5 : 0.05)),
        );

    if (joint.kind === "hat" || joint.kind === "puff") return;
    this.body.add(group);
    this.limbs.push({ joint, group });
  }

  private groupOf(kind: JointKind): Group {
    if (kind === "hat") return this.hat;

    return kind === "puff" ? this.puff : new Group();
  }

  private measure(): Frame {
    const seen = frames.get(this.id);

    if (seen) return seen;
    this.settle(rest, false);
    const box = new Box3().setFromObject(this.root, true);
    const size = box.getSize(new Vector3());

    const frame = {
      center: box.getCenter(new Vector3()),
      size: Math.max(size.x, size.y) + 0.1,
      floor: box.min.y,
    };

    frames.set(this.id, frame);

    return frame;
  }

  private perform(move: MoveName, next: MoveName | null, now: number) {
    this.move = move;
    this.next = next;
    this.startedAt = now;
    this.from = { ...this.pose };
    this.blend = 0;
  }

  private timeAt(now: number): number {
    const { length, loops } = moves[this.move];
    const time = Math.max(0, now - this.startedAt);

    if (!loops) {
      if (time < length || this.next === null) return Math.min(time, length);
      this.perform(this.next, null, now);

      return 0;
    }

    if (this.move === "idle" && now - this.restingSince > napAfterSeconds) {
      this.perform("sleep", null, now);

      return 0;
    }

    if (this.move === "idle" && time >= length * treatEvery) {
      this.perform("flip", "idle", now);

      return 0;
    }

    return time % length;
  }

  private sprung(elapsed: number): Pose {
    const pose = { ...this.pose };
    const step = elapsed / spring.substeps;

    for (const key of loose) {
      const state = this.springs.get(key) ?? { value: pose[key], velocity: 0 };

      for (let index = 0; index < spring.substeps; index++) {
        state.velocity +=
          ((pose[key] - state.value) * spring.stiffness - state.velocity * spring.damping) * step;

        state.value += state.velocity * step;
      }

      this.springs.set(key, state);
      pose[key] = state.value;
    }

    return pose;
  }

  private wear(eyes: Eyes) {
    if (eyes === this.wornEyes) return;
    this.wornEyes = eyes;
    this.eyes[0].geometry = eyeShape(eyes, this.gaze, 0);
    this.eyes[1].geometry = eyeShape(eyes, this.gaze, 1);
  }

  private settle(pose: Pose, small: boolean) {
    const tall = 1 + pose.stretch;
    const thin = 1 / Math.sqrt(tall);
    const { hat } = this.anatomy;
    const floor = frames.get(this.id)?.floor ?? 0;

    this.group.scale.setScalar(Math.max(0.001, pose.size));
    this.root.rotation.set(pose.pitch, pose.yaw + pose.spin * Math.PI * 2, pose.roll);
    this.root.position.set(pose.x, pose.y + floor * (1 - tall), 0);
    this.body.scale.set(thin, tall, thin);
    this.hat.position.set(hat.x - pose.hatRoll * 0.12, hat.y + pose.hatLift, 0);
    this.hat.rotation.z = pose.hatRoll + pose.hatSpin * Math.PI * 2;
    const full = Math.max(0.2, 1 + pose.hatStretch);

    this.puff.scale.set(1 / Math.sqrt(full), full, 1 / Math.sqrt(full));
    this.bend(pose);
    this.root.updateMatrixWorld(true);
    this.stare(pose, small);
  }

  private bend(pose: Pose) {
    let feet = 0;

    for (const { joint, group } of this.limbs) {
      const { kind, side } = joint;

      if (kind === "leg") {
        const swing = pose.stride * Math.sin((pose.step + (feet++ % 2) / 2) * Math.PI * 2);

        group.rotation.set(swing * 0.5, 0, swing * 0.34);
        group.position.y = joint.at[1] + Math.max(0, swing) * 0.19;
      } else if (kind === "wing")
        group.rotation.set(0, -side * 0.5 * Math.max(0, pose.wing), side * pose.wing);
      else if (kind === "tail") group.rotation.z = pose.tail;
      else if (kind === "ear") group.rotation.z = -side * pose.ear;
      else if (kind === "arm") group.rotation.z = side * pose.arm * 0.6;
      else group.rotation.z = joint.turn + side * pose.tool * 0.8;
    }
  }

  private stare(pose: Pose, small: boolean) {
    const { face } = this.anatomy;
    const gap = Math.max(face.gap, spread.has(this.wornEyes) ? 0.25 : 0) * (small ? 1.1 : 1);
    const scale = small ? 1.3 : 1;
    const open = blinking.has(this.wornEyes) ? 1 - pose.blink * 0.88 : 1;
    const turned = this.root.getWorldQuaternion(new Quaternion());

    for (const [index, eye] of this.eyes.entries()) {
      const x = face.x + pose.gazeX + (index === 0 ? -gap : gap);
      const y = face.y + pose.gazeY;
      const { depth, normal } = this.spotAt(x, y);

      eye.position.set(x, y, depth).addScaledVector(normal, 0.012);
      eye.quaternion.setFromUnitVectors(forward, normal);
      eye.scale.set(scale, scale * open, scale);
      eye.visible = normal.clone().applyQuaternion(turned).z > 0.08;
    }
  }

  private spotAt(x: number, y: number): Spot {
    const column = Math.floor(x / cellSize);
    const row = Math.floor(y / cellSize);
    const right = x / cellSize - column;
    const above = y / cellSize - row;
    const normal = new Vector3();
    let depth = 0;

    for (const [corner, weight] of [
      [this.probed(column, row), (1 - right) * (1 - above)],
      [this.probed(column + 1, row), right * (1 - above)],
      [this.probed(column, row + 1), (1 - right) * above],
      [this.probed(column + 1, row + 1), right * above],
    ] as const) {
      depth += corner.depth * weight;
      normal.addScaledVector(corner.normal, weight);
    }

    return { depth, normal: normal.normalize() };
  }

  private probed(column: number, row: number): Spot {
    const key = `${column},${row}`;
    const seen = this.spots.get(key);

    if (seen) return seen;
    const ray = new Raycaster(
      new Vector3(column * cellSize, row * cellSize, 6),
      new Vector3(0, 0, -1),
    );

    const [hit] = ray.intersectObject(this.probe);
    const normal = hit?.face?.normal.clone() ?? forward.clone();

    if (normal.z < 0) normal.negate();
    const spot = { depth: hit?.point.z ?? 0, normal };

    this.spots.set(key, spot);

    return spot;
  }

  private signal(sign: Sign | undefined, time: number) {
    if (sign !== this.shownSign) {
      this.shownSign = sign;
      this.signs.clear();

      if (sign) {
        const { count, shape } = signShapes[sign];
        const geometry = shared(sign, shape);
        const material = sign === "badge" ? badgeMaterial : this.line;

        for (let index = 0; index < count; index++)
          this.signs.add(layered(geometry, material, layers.signs));
      }
    }

    if (sign)
      for (const [index, object] of this.signs.children.entries())
        this.placeSign(sign, object, index, time);
  }

  private placeSign(sign: Sign, object: Group["children"][number], index: number, time: number) {
    const { center, size } = this.frame;
    const x = center.x + size * 0.42;
    const y = center.y + size * 0.4;

    if (sign === "dots") {
      const lift = Math.max(0, wave(time, 1.2, -index * 0.16));

      object.position.set(x - 0.16 + index * 0.29, y + 0.14 + 0.12 * lift, 0);
      object.scale.setScalar(0.7 + 0.4 * lift);
    } else if (sign === "badge") {
      object.position.set(x, y, 0);
      object.scale.setScalar(1 + 0.16 * Math.max(0, wave(time, 1.3)));
    } else if (sign === "snore") {
      const drift = (time / 4 + index / 3) % 1;

      object.position.set(
        x - 0.25 + drift * 0.4 + 0.06 * wave(drift, 0.6),
        y - 0.35 + drift * 0.75,
        0,
      );

      object.scale.setScalar(Math.sin(drift * Math.PI) * (0.55 + drift * 0.7) + 0.001);
    } else {
      const { burst } = this.pose;
      const angle = (index / 6 - 0.5) * 2.5;
      const reach = size * (0.6 + 0.14 * burst);
      const length = burst > 0 && burst < 1 ? Math.sin(burst * Math.PI) : 0;

      object.position.set(
        center.x + Math.sin(angle) * reach,
        center.y + 0.1 + Math.cos(angle) * reach,
        0,
      );

      object.rotation.z = -angle;
      object.visible = length > 0.02;
      object.scale.set(length + 0.001, length + 0.001, 1);
    }
  }
}
