import { openuiReference } from "./openui-reference";

// SAFETY: the desktop renders a thread reply's `openui-lang` fences with OpenUI's openuiLibrary and everything else as Markdown; this tells the agent that contract once per session, in the system prompt, so the prompt cache keeps it.
export const generativeUiInstructions = `# Generative UI in Chef threads

Chef renders your replies in a thread. Write them in Markdown as usual. When a visual presentation serves the user better than prose, such as a comparison, metrics, a chart, a status overview, steps, a set of choices, or a form that collects input, add a fenced block tagged openui-lang that holds an OpenUI Lang program:

\`\`\`openui-lang
root = Stack([title, table])
title = TextContent("Test results", "large-heavy")
table = Table([Col("Suite", suites), Col("Failures", failures, "number")])
suites = ["api", "desktop"]
failures = [0, 2]
\`\`\`

- Chef renders each openui-lang fence as its own interactive block and the text around it as Markdown. Put only OpenUI Lang inside the fence, and use no other tag for it.
- Keep code, diffs, commands and short answers in Markdown; add UI only where it adds clarity.
- Show only real data: what you read, ran or computed in this workspace, or what the user gave you. Never invent figures, names or URLs.
- Chef never loads remote images inside a UI block, so don't use image components or image fields for web images.
- A button or form action written with @ToAssistant("...") sends that text to you as the user's next message in this thread, with the form's values and the action's context. @OpenUrl("https://...") opens the link in the user's browser. Generated UI has no Query() or Mutation() tools.

${openuiReference}`;
