import type { PerspectiveCamera } from "three";

import type { Beast } from "./beast";

export const fieldOfView = 22;

export const weights = {
  small: { outline: 0.125, stroke: 0.035 },
  large: { outline: 0.07, stroke: 0.012 },
} as const;

export function frameBeast(camera: PerspectiveCamera, beast: Beast, room: number) {
  const { center, size } = beast.frame;
  const distance = (size * room * 1.04) / 2 / Math.tan((fieldOfView * Math.PI) / 360);

  camera.position.set(center.x, center.y, distance + 0.5);
  camera.lookAt(center.x, center.y, 0);
}
