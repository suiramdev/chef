export const counts = new Intl.NumberFormat("en-US");

export function plural(count: number, word: string) {
  return `${counts.format(count)} ${word}${count === 1 ? "" : "s"}`;
}
