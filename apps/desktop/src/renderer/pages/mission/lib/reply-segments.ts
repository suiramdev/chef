export type ReplySegment =
  | { readonly kind: "markdown"; readonly text: string }
  | { readonly kind: "ui"; readonly code: string; readonly closed: boolean };

// SAFETY: a program that can't render still shows its source as plain text, so a reply never silently loses it.
export const uiSource = (code: string) => `\`\`\`\`text\n${code}\n\`\`\`\``;

const uiTags: ReadonlySet<string> = new Set(["openui-lang", "openui"]);

const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/;

interface Fence {
  readonly marker: string;
  readonly ui: boolean;
  readonly lines: string[];
}

const closes = (fence: Fence, line: string) => {
  const [, marker = ""] = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line) ?? [];

  return marker.startsWith(fence.marker.charAt(0)) && marker.length >= fence.marker.length;
};

// SAFETY: only a top-level fence tagged openui-lang holds generated UI; its tag must start the info string, and a fence nested in another code block stays that block's text, as CommonMark reads it.
export function replySegments(text: string): ReplySegment[] {
  const segments: ReplySegment[] = [];
  let markdown: string[] = [];
  let fence: Fence | undefined;

  const flush = () => {
    if (markdown.some((line) => line.trim()))
      segments.push({ kind: "markdown", text: markdown.join("\n") });

    markdown = [];
  };

  for (const line of text.split("\n")) {
    if (fence) {
      if (closes(fence, line)) {
        if (fence.ui) segments.push({ kind: "ui", code: fence.lines.join("\n"), closed: true });
        else markdown.push(...fence.lines, line);

        fence = undefined;
      } else fence.lines.push(line);

      continue;
    }

    const [, marker = "", info = ""] = opening.exec(line) ?? [];

    // SAFETY: a backtick fence's info string can't contain a backtick, so such a line is inline code, not a fence.
    if (!marker || (marker.startsWith("`") && info.includes("`"))) {
      markdown.push(line);

      continue;
    }

    const ui = uiTags.has(info.trim().split(/\s/, 1).join("").toLowerCase());

    if (ui) flush();
    fence = { marker, ui, lines: ui ? [] : [line] };
  }

  if (fence?.ui) segments.push({ kind: "ui", code: fence.lines.join("\n"), closed: false });
  else if (fence) markdown.push(...fence.lines);

  flush();

  return segments;
}
