// SAFETY: a program that can't render still shows its source as plain text, so an interface is never silently lost.
export const interfaceSource = (program: string) => `\`\`\`\`text\n${program}\n\`\`\`\``;
