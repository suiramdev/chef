export function moveItem<T>(items: ReadonlyArray<T>, from: number, to: number): ReadonlyArray<T> {
  const target = Math.max(0, Math.min(to, items.length - 1));

  if (from === -1 || from === target) return items;
  return items.toSpliced(from, 1).toSpliced(target, 0, items[from]!);
}
