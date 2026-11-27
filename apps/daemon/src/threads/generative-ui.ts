import { interfacesPerReply, type GenerativeUiMode } from "@chef/domain";
import { createParser, type LibraryJSONSchema } from "@openuidev/lang-core";

import type { AgentInterfaces } from "../agents/request";
import librarySchema from "./openui-library.json" with { type: "json" };
import { openuiLibraryRoot, openuiReference } from "./openui-reference";

// SAFETY: the JSON is OpenUI's own toJSONSchema() output for the pinned library, written by tooling/openui-reference.mjs.
const parser = createParser(librarySchema as LibraryJSONSchema, openuiLibraryRoot);

const errorLimit = 8;

// SAFETY: only what the desktop could render reaches a thread; the agent gets OpenUI's own messages, which name the expected signature, so it can fix the program and call show_ui again.
function validate(program: string): string | undefined {
  const { root, meta } = parser.parse(program);
  const errors = meta.errors
    .filter((error) => error.severity !== "warning")
    .slice(0, errorLimit)
    .map((error) =>
      error.statementId ? `"${error.statementId}": ${error.message}` : error.message,
    );

  if (meta.unresolved.length > 0)
    errors.push(`These names are used but never defined: ${meta.unresolved.join(", ")}.`);

  if (!root && errors.length === 0)
    errors.push(
      `The program defines no interface. Start it with root = ${openuiLibraryRoot}(...); call openui_reference for the language.`,
    );

  return errors.length > 0
    ? `Chef can't show this interface. Fix the program and call show_ui again:\n- ${errors.join("\n- ")}`
    : undefined;
}

const interfaces: AgentInterfaces = {
  reference: openuiReference,
  limit: interfacesPerReply,
  validate,
};

const when: Record<Exclude<GenerativeUiMode, "off">, string> = {
  "when-asked": `Use show_ui only when the user explicitly asks to see something visual or interactive in this conversation: words like show, visualize, chart, graph, plot, dashboard, diagram, form or UI. Otherwise reply in Markdown, even where a chart might help; at most, offer one in a sentence.`,
  auto: `Default to text. Before showing an interface, decide in order and stop at the first match:
1. If the answer is complete as prose, a Markdown list or table, or code, write it in Markdown and don't call show_ui. Most replies are like this.
2. If the user asks to see something (show, visualize, chart, dashboard, diagram, form, UI), show it.
3. Show an interface on your own only when it conveys what text can't: a trend or comparison across real data, the state of many items at once, or choices and inputs you need from the user to continue.`,
};

// SAFETY: interfaces are gated by the user's setting: off gives the agent neither the instructions nor the tools; otherwise the full OpenUI reference stays out of the prompt until the agent asks for it.
export function generativeUi(
  mode: GenerativeUiMode,
): { readonly instructions: string; readonly interfaces: AgentInterfaces } | undefined {
  if (mode === "off") return undefined;

  return {
    interfaces,
    instructions: `# Interfaces in Chef threads

Chef renders your messages to the user as Markdown. With the show_ui tool you can also show the user an interactive interface that you compose freely from OpenUI's components: charts, tables, cards, forms, buttons, tabs and more. Chef displays it in the chat as soon as show_ui succeeds, in order with your messages.

${when[mode]}

Rules for show_ui:
- At most ${interfacesPerReply} interfaces per reply; Chef refuses more. Prefer one interface that answers the question over several small ones.
- Show only real data: what you read, ran or computed in this workspace, or what the user gave you. Never invent figures, names or URLs.
- Don't announce, describe or repeat an interface in your messages; mention it only to add what it doesn't show.
- Keep each interface focused on one purpose, with at most two primary actions.
- Chef never loads remote images in an interface.
- A button or form action written @ToAssistant("...") sends that text to you as the user's next message, with the form's values and the action's context; @OpenUrl("https://...") opens the user's browser. Interfaces have no Query() or Mutation() tools.
- Before your first show_ui in this conversation, call openui_reference to learn OpenUI Lang. show_ui rejects an invalid program and says what to fix.
- Never write OpenUI Lang in a message; only show_ui renders it.`,
  };
}
