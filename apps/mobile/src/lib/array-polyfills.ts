export function toSorted<Item>(
  this: ReadonlyArray<Item>,
  compare?: (left: Item, right: Item) => number,
): Array<Item> {
  return [...this].sort(compare);
}

export function toReversed<Item>(this: ReadonlyArray<Item>): Array<Item> {
  return [...this].reverse();
}
