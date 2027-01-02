import { lookOf, stillOf } from "@chef/avatars";
import type { AgentAvatarId } from "@chef/domain";

import type { MissionReceipt, ReceiptRow } from "../model/mission-receipt";

export const receiptWidth = 352;

const sharpness = 2;
const margin = 26;
const padding = 22;
const tooth = 8;
const left = margin + padding;
const right = receiptWidth - margin - padding;
const middle = receiptWidth / 2;
const portrait = 96;
const headroom = 10;
const dash = 4;
const dashes = 32;
const paper = "#fdfcf7";
const table = "#d9d3c5";
const ink = "#23211f";
const faded = "#6f6b64";
const mono = 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, monospace';
const text = `12px ${mono}`;
const strong = `700 13px ${mono}`;
const total = `700 17px ${mono}`;

function wrap(context: CanvasRenderingContext2D, value: string, width: number, most: number) {
  const lines: Array<string> = [];
  let rest = Array.from(value.trim());

  while (rest.length > 0 && lines.length < most) {
    let end = rest.length;

    while (end > 1 && context.measureText(rest.slice(0, end).join("")).width > width) end--;

    if (end < rest.length && lines.length === most - 1) {
      const kept = rest.slice(0, Math.max(1, end - 1)).join("");

      return [...lines, `${kept.trimEnd()}…`];
    }

    const space = end < rest.length ? rest.lastIndexOf(" ", end) : -1;

    if (space > 0) end = space;
    lines.push(rest.slice(0, end).join(""));
    rest = Array.from(rest.slice(end).join("").trimStart());
  }

  return lines;
}

async function printedPortrait(avatar: AgentAvatarId): Promise<HTMLCanvasElement | null> {
  const still = stillOf(avatar, "large");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!still || !context) return null;
  const image = new Image();

  image.src = still;
  await image.decode();
  canvas.width = portrait;
  canvas.height = portrait;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, portrait, portrait);
  const pixels = context.getImageData(0, 0, portrait, portrait);
  const light = new Float32Array(portrait * portrait);
  const felt = new Uint8Array(portrait * portrait);

  for (let at = 0; at < light.length; at++) {
    const [red = 0, green = 0, blue = 0, alpha = 0] = pixels.data.subarray(at * 4, at * 4 + 4);
    const shade = (0.3 * red + 0.59 * green + 0.11 * blue) / 255;

    felt[at] = alpha > 127 ? 1 : 0;
    light[at] = felt[at] ? 255 * shade ** 0.65 : 255;
  }

  const outlined = (at: number) =>
    felt[at] === 1 && [at - 1, at + 1, at - portrait, at + portrait].some((next) => !felt[next]);

  for (let at = 0; at < light.length; at++) {
    const before = light[at] ?? 0;
    const dark = before < 128;
    const share = (before - (dark ? 0 : 255)) / 8;
    const column = at % portrait;

    for (const [across, down] of [
      [1, 0],
      [2, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
      [0, 2],
    ] as const) {
      const next = at + across + down * portrait;

      if (column + across >= 0 && column + across < portrait && next < light.length)
        light[next] = (light[next] ?? 0) + share;
    }

    pixels.data.set([35, 33, 31, felt[at] && (dark || outlined(at)) ? 255 : 0], at * 4);
  }

  context.putImageData(pixels, 0, 0);

  return canvas;
}

function paperShape(context: CanvasRenderingContext2D, height: number) {
  const teeth = Math.round((receiptWidth - margin * 2) / tooth);
  const step = (receiptWidth - margin * 2) / teeth;

  context.beginPath();
  context.moveTo(margin, margin + tooth / 2);

  for (let at = 0; at < teeth; at++) {
    context.lineTo(margin + step * (at + 0.5), margin);
    context.lineTo(margin + step * (at + 1), margin + tooth / 2);
  }

  context.lineTo(receiptWidth - margin, height - margin - tooth / 2);

  for (let at = teeth; at > 0; at--) {
    context.lineTo(margin + step * (at - 0.5), height - margin);
    context.lineTo(margin + step * (at - 1), height - margin - tooth / 2);
  }

  context.closePath();
}

export async function receiptImage(
  receipt: MissionReceipt,
  avatar: AgentAvatarId | undefined,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");

  if (!context) throw new Error("This window can't draw the receipt.");
  const [face] = await Promise.all([
    avatar === undefined ? null : printedPortrait(avatar).catch(() => null),
    document.fonts.load('700 26px "Allo"'),
  ]);

  const paints: Array<() => void> = [];
  let height = margin + padding;

  const place = (size: number, paint: (top: number) => void) => {
    const top = height;

    paints.push(() => paint(top));
    height += size;
  };

  const gap = (size: number) => {
    height += size;
  };

  const centered = (value: string, font: string, color: string, size: number, most = 1) => {
    context.font = font;

    for (const line of wrap(context, value, right - left, most))
      place(size, (top) => {
        context.font = font;
        context.fillStyle = color;
        context.textAlign = "center";
        context.fillText(line, middle, top + size / 2);
      });
  };

  const rule = () => {
    gap(10);
    place(1, (top) => {
      context.strokeStyle = faded;
      context.setLineDash([dash, (right - left - dash * dashes) / (dashes - 1)]);
      context.beginPath();
      context.moveTo(left, top + 0.5);
      context.lineTo(right, top + 0.5);
      context.stroke();
    });

    gap(10);
  };

  const row = ({ label, value }: ReceiptRow, font: string, size: number) =>
    place(size, (top) => {
      context.font = font;
      context.fillStyle = ink;
      context.textAlign = "right";
      context.fillText(value, right, top + size / 2);
      context.textAlign = "left";
      const room = right - left - context.measureText(value).width - 12;

      context.fillText(wrap(context, label, room, 1)[0] ?? "", left, top + size / 2);
    });

  if (face)
    place(portrait - headroom, (top) => {
      context.imageSmoothingEnabled = false;
      context.drawImage(face, middle - portrait / 2, top - headroom, portrait, portrait);
    });

  gap(6);

  centered("chef.", '700 26px "Allo", sans-serif', ink, 32);

  if (receipt.servedBy !== null) centered(`Served by ${receipt.servedBy}`, text, ink, 18);
  centered(receipt.date, text, faded, 18);
  rule();

  if (receipt.name !== null) {
    centered(receipt.name, strong, ink, 18, 3);
    rule();
  }

  for (const section of receipt.sections) {
    for (const item of section) row(item, text, 20);
    rule();
  }

  row(receipt.total, total, 28);
  gap(12);
  centered("API-equivalent estimate in USD,", `11px ${mono}`, faded, 15);
  centered("not an invoice.", `11px ${mono}`, faded, 15);
  gap(12);
  centered("Compliments to the chef!", text, ink, 18);
  height += padding + margin;

  canvas.width = receiptWidth * sharpness;
  canvas.height = Math.ceil(height * sharpness);
  context.scale(sharpness, sharpness);
  context.textBaseline = "middle";
  context.fillStyle = avatar === undefined ? table : lookOf(avatar).color;
  context.fillRect(0, 0, receiptWidth, height);

  context.save();
  context.shadowColor = "rgb(0 0 0 / 0.28)";
  context.shadowBlur = 18 * sharpness;
  context.shadowOffsetY = 6 * sharpness;
  context.fillStyle = paper;
  paperShape(context, height);
  context.fill();
  context.restore();

  for (const paint of paints) paint();

  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The receipt image is empty."))),
      "image/png",
    ),
  );
}
