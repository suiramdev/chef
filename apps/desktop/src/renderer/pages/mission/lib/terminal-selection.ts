export const terminalSelectionLimit = 20_000;

const cutNotice = `[Cut to the last ${terminalSelectionLimit.toLocaleString("en-US")} characters of the selection]`;

export function terminalCodeBlock(selection: string): string {
  const text = selection
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[^\P{Cc}\n\t]/gu, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/^\n+|\n+$/g, "");

  const cut = text.length > terminalSelectionLimit;
  const kept = cut ? text.slice(-terminalSelectionLimit).replace(/^[\udc00-\udfff]/, "") : text;
  const longestRun = Math.max(0, ...(kept.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));

  return `${fence}\n${cut ? `${cutNotice}\n` : ""}${kept}\n${fence}\n`;
}

export function withCodeBlock(text: string, block: string): string {
  if (!text) return block;

  return `${text}${text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n"}${block}`;
}
