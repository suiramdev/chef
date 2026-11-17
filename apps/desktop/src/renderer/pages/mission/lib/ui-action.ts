import type { ActionEvent } from "@openuidev/react-lang";

const emptyJson: ReadonlySet<string | undefined> = new Set([undefined, "null", "{}", "[]"]);

const jsonBlock = (label: string, json: string | undefined) =>
  emptyJson.has(json) ? [] : [`${label}:\n\`\`\`json\n${json}\n\`\`\``];

// SAFETY: the agent reads what the user chose in a generated interface from the message itself, as OpenUI's continue_conversation expects: the action's text, then its context and the form's values.
export function uiActionPrompt(event: ActionEvent): string {
  return [
    event.humanFriendlyMessage.trim() || "Continue",
    ...jsonBlock("Context", JSON.stringify(event.params["context"], null, 2)),
    ...jsonBlock(
      event.formName ? `Form "${event.formName}" values` : "Form values",
      JSON.stringify(event.formState, null, 2),
    ),
  ].join("\n\n");
}
