const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function agentLine(name: string | null, predicate: string): string {
  return name === null ? capitalized(predicate.replace(/^is /, "")) : `${name} ${predicate}`;
}
