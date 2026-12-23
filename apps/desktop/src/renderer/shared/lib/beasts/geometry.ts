import {
  type BufferAttribute,
  type BufferGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  EdgesGeometry,
  IcosahedronGeometry,
  type InterleavedBufferAttribute,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

export type Point = readonly [number, number, number];

type Sculpt = (point: Vector3) => void;

function signedVolume(
  position: BufferAttribute | InterleavedBufferAttribute,
  index: BufferAttribute,
) {
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let volume = 0;

  for (let corner = 0; corner < index.count; corner += 3) {
    a.fromBufferAttribute(position, index.getX(corner));
    b.fromBufferAttribute(position, index.getX(corner + 1));
    c.fromBufferAttribute(position, index.getX(corner + 2));
    volume += a.dot(b.cross(c));
  }

  return volume;
}

export function weld(source: BufferGeometry): BufferGeometry {
  const bare = source.clone();

  for (const name of ["normal", "uv"]) if (bare.hasAttribute(name)) bare.deleteAttribute(name);
  const welded = mergeVertices(bare, 1e-3);
  const index = welded.index!;

  if (signedVolume(welded.getAttribute("position"), index) < 0)
    for (let corner = 0; corner < index.count; corner += 3) {
      const first = index.getX(corner);

      index.setX(corner, index.getX(corner + 2));
      index.setX(corner + 2, first);
    }

  welded.computeVertexNormals();

  return welded;
}

export const fuse = (...parts: BufferGeometry[]): BufferGeometry =>
  mergeGeometries(parts.map(weld));

function sculpted(sculpt: Sculpt, detail = 13): BufferGeometry {
  const sphere = new IcosahedronGeometry(1, detail);
  const position = sphere.getAttribute("position");
  const point = new Vector3();

  for (let index = 0; index < position.count; index++) {
    point.fromBufferAttribute(position, index).normalize();
    sculpt(point);
    position.setXYZ(index, point.x, point.y, point.z);
  }

  return sphere;
}

export const blob = (
  width: number,
  height: number,
  depth: number,
  squareness = 2,
  sculpt?: Sculpt,
  detail?: number,
): BufferGeometry =>
  sculpted((point) => {
    const reach =
      Math.abs(point.x) ** squareness +
      Math.abs(point.y) ** squareness +
      Math.abs(point.z) ** squareness;

    point.multiplyScalar(reach ** (-1 / squareness));
    point.set(point.x * width, point.y * height, point.z * depth);
    sculpt?.(point);
  }, detail);

export const ball = (radius: number): BufferGeometry => new SphereGeometry(radius, 28, 20);

export const capsule = (radius: number, length: number): BufferGeometry =>
  new CapsuleGeometry(radius, length, 8, 20);

export const tube = (
  points: ReadonlyArray<Point>,
  radius: number,
  closed = false,
): BufferGeometry =>
  new TubeGeometry(
    new CatmullRomCurve3(
      points.map((point) => new Vector3(...point)),
      closed,
    ),
    28,
    radius,
    10,
    closed,
  );

export const cord = (points: ReadonlyArray<Point>, radius: number): BufferGeometry =>
  fuse(
    tube(points, radius),
    ball(radius).translate(...points.at(-1)!),
    ball(radius).translate(...points[0]!),
  );

export const spike = (radius: number, length: number): BufferGeometry =>
  blob(
    radius,
    length,
    radius,
    2,
    (point) => {
      const taper = 1.1 - ((point.y / length + 1) / 2) * 0.95;

      point.x *= taper;
      point.z *= taper;
    },
    8,
  ).translate(0, length * 0.75, 0);

export const puff = (
  radius: number,
  height: number,
  lobes: number,
  swell: number,
): BufferGeometry =>
  sculpted((point) => {
    const turn = Math.atan2(point.z, point.x);
    const girth = Math.sqrt(Math.max(0, 1 - point.y * point.y));
    const lobe = 1 + swell * girth * 0.62 * Math.cos(turn * (lobes + 1) + 0.9);
    const waist = point.y < 0 ? 1 - 0.34 * point.y * point.y : 1;
    const crown = point.y > 0 ? 1 + swell * 0.5 * Math.cos(turn * lobes) * girth : 1;

    point.set(
      point.x * radius * lobe * waist,
      point.y * height * crown,
      point.z * radius * lobe * waist,
    );
  });

export function rounded(source: BufferGeometry, radius = 0.1): BufferGeometry {
  const edges = new EdgesGeometry(source, 12).getAttribute("position");
  const parts = [source];
  const corners = new Set<string>();
  const up = new Vector3(0, 1, 0);

  for (let index = 0; index < edges.count; index += 2) {
    const from = new Vector3().fromBufferAttribute(edges, index);
    const to = new Vector3().fromBufferAttribute(edges, index + 1);

    const along = new Matrix4().compose(
      from.clone().add(to).multiplyScalar(0.5),
      new Quaternion().setFromUnitVectors(up, to.clone().sub(from).normalize()),
      new Vector3(1, 1, 1),
    );

    parts.push(new CylinderGeometry(radius, radius, from.distanceTo(to), 12).applyMatrix4(along));

    for (const corner of [from, to]) {
      const key = corner
        .toArray()
        .map((value) => value.toFixed(2))
        .join();

      if (corners.has(key)) continue;
      corners.add(key);
      parts.push(new SphereGeometry(radius, 14, 10).translate(corner.x, corner.y, corner.z));
    }
  }

  return fuse(...parts);
}
