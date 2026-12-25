export function listNames(names: ReadonlyArray<string>): string {
  if (names.length <= 2) return names.join(" and ");

  return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}
