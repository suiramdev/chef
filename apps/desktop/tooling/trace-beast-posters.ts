import { type AgentAvatarId, agentAvatarIds } from "@chef/domain";
import { PerspectiveCamera, Scene, WebGLRenderer } from "three";

import { Beast } from "../src/renderer/shared/lib/beasts/beast";
import { fieldOfView, frameBeast, weights } from "../src/renderer/shared/lib/beasts/framing";

const pixels = 640;
const tolerance = { small: 0.24, large: 0.13 } as const;

type Spot = readonly [x: number, y: number];

type Weight = keyof typeof weights;

function distanceToLine([x, y]: Spot, [ax, ay]: Spot, [bx, by]: Spot): number {
  const length = Math.hypot(bx - ax, by - ay);

  return length === 0
    ? Math.hypot(x - ax, y - ay)
    : Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length;
}

function simplified(line: ReadonlyArray<Spot>, slack: number): ReadonlyArray<Spot> {
  const first = line[0]!;
  const last = line.at(-1)!;
  let widest = 0;
  let split = 0;

  for (let index = 1; index < line.length - 1; index++) {
    const distance = distanceToLine(line[index]!, first, last);

    if (distance > widest) {
      widest = distance;
      split = index;
    }
  }

  return widest <= slack
    ? [first, last]
    : [
        ...simplified(line.slice(0, split + 1), slack).slice(0, -1),
        ...simplified(line.slice(split), slack),
      ];
}

function outlines(cover: Uint8Array): ReadonlyArray<ReadonlyArray<Spot>> {
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= pixels || y >= pixels ? 0 : cover[(y * pixels + x) * 4 + 3]!;

  const links = new Map<string, { to: string; from: Spot }>();

  const cross = (x1: number, y1: number, x2: number, y2: number): Spot => {
    const share = (127.5 - at(x1, y1)) / (at(x2, y2) - at(x1, y1));

    return [x1 + (x2 - x1) * share, y1 + (y2 - y1) * share];
  };

  for (let y = -1; y < pixels; y++)
    for (let x = -1; x < pixels; x++) {
      const inside = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)].map(
        (value) => value > 127.5,
      );

      const edges = [
        { key: `h${x},${y}`, spot: () => cross(x, y, x + 1, y) },
        { key: `v${x + 1},${y}`, spot: () => cross(x + 1, y, x + 1, y + 1) },
        { key: `h${x},${y + 1}`, spot: () => cross(x, y + 1, x + 1, y + 1) },
        { key: `v${x},${y}`, spot: () => cross(x, y, x, y + 1) },
      ];

      for (let edge = 0; edge < 4; edge++) {
        if (inside[edge] || !inside[(edge + 1) % 4]) continue;
        let exit = (edge + 1) % 4;

        while (inside[(exit + 1) % 4]) exit = (exit + 1) % 4;
        links.set(edges[edge]!.key, { to: edges[exit]!.key, from: edges[edge]!.spot() });
      }
    }

  const loops: Spot[][] = [];

  while (links.size > 0) {
    const loop: Spot[] = [];
    let key: string | undefined = links.keys().next().value;

    while (key !== undefined) {
      const link = links.get(key);

      if (!link) break;
      links.delete(key);
      loop.push(link.from);
      key = link.to;
    }

    loops.push(loop);
  }

  return loops;
}

function traced(cover: Uint8Array, slack: number): string {
  const scale = 100 / pixels;
  const place = (value: number) => String(Math.round((value + 0.5) * scale * 10) / 10);

  return outlines(cover)
    .filter((loop) => loop.length > 24)
    .map((loop) => {
      const half = Math.floor(loop.length / 2);
      const spots = [
        ...simplified(loop.slice(0, half + 1), slack / scale).slice(0, -1),
        ...simplified([...loop.slice(half), loop[0]!], slack / scale).slice(0, -1),
      ];

      return `M${spots.map(([x, y]) => `${place(x)} ${place(pixels - 1 - y)}`).join("L")}Z`;
    })
    .join("");
}

export function drawPosters(): Record<string, Record<Weight, string>> {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  const camera = new PerspectiveCamera(fieldOfView, 1, 0.1, 60);
  const scene = new Scene();
  const cover = new Uint8Array(pixels * pixels * 4);

  renderer.setPixelRatio(1);
  renderer.setSize(pixels, pixels, false);
  renderer.setClearColor(0, 0);

  const poster = (id: AgentAvatarId, weight: Weight) => {
    const beast = new Beast(id, "idle", 0);

    beast.tint("#000000", weights[weight]);
    beast.advance(0, 0, weight === "small");
    frameBeast(camera, beast, 1);
    scene.add(beast.group);
    renderer.render(scene, camera);
    scene.remove(beast.group);
    const gl = renderer.getContext();

    gl.readPixels(0, 0, pixels, pixels, gl.RGBA, gl.UNSIGNED_BYTE, cover);

    return traced(cover, tolerance[weight]);
  };

  return Object.fromEntries(
    agentAvatarIds.map((id) => [id, { small: poster(id, "small"), large: poster(id, "large") }]),
  );
}
