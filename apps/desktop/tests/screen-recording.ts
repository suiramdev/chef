import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Page } from "@playwright/test";
import { GIFEncoder, nearestColorIndex, type Palette, quantize } from "gifenc";

import type { DesktopFixture } from "./desktop-fixture";

const exactColors = 96;
const blendedColors = 128;

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Frame {
  file: string;
  delay: number;
}

async function pixels(window: Page, file: string) {
  const source = (await readFile(file)).toString("base64");

  const decoded = await window.evaluate(async (png) => {
    const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(image.width, image.height).getContext("2d");

    if (!context) throw new Error("Expected a canvas");
    context.drawImage(image, 0, 0);

    const { data } = context.getImageData(0, 0, image.width, image.height);
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();

      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(new Blob([data]));
    });

    return { width: image.width, height: image.height, rgba: url.slice(url.indexOf(",") + 1) };
  }, source);

  return { ...decoded, rgba: new Uint8Array(Buffer.from(decoded.rgba, "base64")) };
}

const colorAt = (rgba: Uint8Array, at: number) =>
  ((rgba[at] ?? 0) << 16) | ((rgba[at + 1] ?? 0) << 8) | (rgba[at + 2] ?? 0);

const channels = (color: number) => [color >> 16, (color >> 8) & 255, color & 255];

function paletteOf(rgba: Uint8Array): Palette {
  const counts = new Map<number, number>();

  for (let at = 0; at < rgba.length; at += 4) {
    const color = colorAt(rgba, at);

    counts.set(color, (counts.get(color) ?? 0) + 1);
  }

  const frequent = [...counts]
    .toSorted(([, left], [, right]) => right - left)
    .slice(0, exactColors)
    .map(([color]) => channels(color));

  return [...frequent, ...quantize(rgba, blendedColors)];
}

function indexer(palette: Palette) {
  const known = new Map<number, number>();

  return (rgba: Uint8Array) => {
    const index = new Uint8Array(rgba.length / 4);

    for (let pixel = 0; pixel < index.length; pixel++) {
      const color = colorAt(rgba, pixel * 4);
      const nearest = known.get(color) ?? nearestColorIndex(palette, channels(color));

      known.set(color, nearest);
      index[pixel] = nearest;
    }

    return index;
  };
}

export class ScreenRecording {
  private readonly frames: Frame[] = [];

  constructor(
    private readonly desktop: DesktopFixture,
    private readonly window: Page,
    private readonly area: Area,
    private readonly directory: string,
  ) {}

  async frame(delay: number): Promise<void> {
    const file = path.join(this.directory, `frame-${this.frames.length}.png`);

    await this.desktop.screenshot(file, { boundingBox: async () => this.area });
    this.frames.push({ file, delay });
  }

  async live(duration: number): Promise<void> {
    const start = performance.now();
    let last = start;

    while (last - start < duration) {
      await this.frame(0);

      const now = performance.now();
      const frame = this.frames.at(-1);

      if (frame) frame.delay = now - last;
      last = now;
    }
  }

  async save(destination: string): Promise<void> {
    const middle = this.frames[Math.floor(this.frames.length / 2)];
    const samples = [this.frames[0], middle, this.frames.at(-1), ...this.frames.slice(-20)];
    const sampled: Uint8Array[] = [];

    for (const sample of samples)
      if (sample) sampled.push((await pixels(this.window, sample.file)).rgba);

    const palette = paletteOf(new Uint8Array(Buffer.concat(sampled)));
    const indexed = indexer(palette);
    const transparent = palette.length;
    const encoder = GIFEncoder();
    let previous: Uint8Array | undefined;

    for (const { file, delay } of this.frames) {
      const { rgba, width, height } = await pixels(this.window, file);
      const index = indexed(rgba);
      const shown = previous;

      encoder.writeFrame(
        shown ? index.map((color, at) => (color === shown[at] ? transparent : color)) : index,
        width,
        height,
        {
          ...(shown
            ? { transparent: true, transparentIndex: transparent }
            : { palette: [...palette, [0, 0, 0]], repeat: 0 }),
          delay,
          dispose: 1,
        },
      );

      previous = index;
    }

    encoder.finish();
    await writeFile(destination, encoder.bytes());
  }
}
