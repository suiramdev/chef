import type { OverridePoints } from "./points";

export interface FoundPoint {
  readonly target: string;
  readonly file: string | undefined;
}

export function find(points: OverridePoints, words: ReadonlyArray<string>) {
  const wanted = words.flatMap((word) => word.toLowerCase().split(/\s+/)).filter(Boolean);

  const found = [...Object.entries(points.app), ...Object.entries(points.daemon)]
    .map(([address, fingerprint]): FoundPoint => ({
      target: `${address}@${fingerprint}`,
      file: points.files[address.slice(0, address.indexOf("#"))],
    }))
    .filter(({ target }) => wanted.every((word) => target.toLowerCase().includes(word)));

  const operations = points.operations
    .filter((name) => wanted.every((word) => name.toLowerCase().includes(word)))
    .map((target): FoundPoint => ({ target, file: undefined }));

  return [...operations, ...found];
}
