import {
  CredentialLabel,
  credentialLabelLimit,
  CredentialName,
  credentialNamePattern,
  credentialReasonLimit,
  credentialRequestLimit,
  listCredentialsToolName,
  requestCredentialToolName,
} from "@chef/domain";
import { Effect, Option, Schema } from "effect";

import { type AgentCredentials, isReserved } from "../../agents/credentials";
import type { AgentApprovalDecision, AgentApprovalRequest } from "../../agents/request";
import { attempt, runPromise } from "../../shared/errors";
import type { PiExtension, PiTool, PiToolResult } from "./sdk";
import { text } from "./tool-reply";

const CredentialAsk = Schema.Struct({
  reason: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(credentialReasonLimit)),
  credentials: Schema.Array(Schema.Struct({ name: CredentialName, label: CredentialLabel })).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(credentialRequestLimit),
  ),
  replace: Schema.optional(Schema.Boolean),
});

const decodeAsk = Schema.decodeUnknownOption(CredentialAsk);

const usage = (names: ReadonlyArray<string>) =>
  `Use ${names.map((name) => `$${name}`).join(" and ")} in a bash command: Chef sets the variable only for a command that names it, and hides the value in the output. For a program that reads it from its environment, name it in front, like ${names[0]}="$${names[0]}" node script.js.`;

const failed = (message: string) => ({
  content: text(message),
  details: undefined,
  isError: true,
});

const answered = (message: string) => ({ content: text(message), details: undefined });

export interface CredentialAsker {
  readonly ask: (request: AgentApprovalRequest) => Promise<AgentApprovalDecision>;
  readonly interrupted: (decision: AgentApprovalDecision, abort: () => void) => void;
}

export const credentialTools = (
  credentials: AgentCredentials,
  { ask, interrupted }: CredentialAsker,
): PiTool[] => [
  {
    name: requestCredentialToolName,
    label: "Request a credential",
    description:
      "Ask the user for an API key, token, password or other secret you need, in a secure form outside the chat. Chef encrypts what they enter; you never see it. You get the name of an environment variable to use in bash commands. Call it as soon as you need a secret you don't have, after list_credentials. Never ask the user to type or paste a secret in the chat, in ask_user_question or into a file.",
    promptSnippet: "Ask the user for an API key, password or other secret in a secure form.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["reason", "credentials"],
      properties: {
        reason: {
          type: "string",
          maxLength: credentialReasonLimit,
          description:
            "One or two sentences for the user: what you will use it for, the access it needs, and where to find or create it.",
        },
        credentials: {
          type: "array",
          minItems: 1,
          maxItems: credentialRequestLimit,
          description:
            "What to ask for. Ask together only for what belongs together, like a username and its password.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "label"],
            properties: {
              name: {
                type: "string",
                pattern: credentialNamePattern,
                description: "The environment variable to save it as, like STRIPE_API_KEY.",
              },
              label: {
                type: "string",
                maxLength: credentialLabelLimit,
                description: "What the user sees above the field, like Stripe API key.",
              },
            },
          },
        },
        replace: {
          type: "boolean",
          description:
            "true to ask again for a credential that is already saved, because the service rejected it. Leave it out otherwise.",
        },
      },
    },
    execute: (toolCallId, params, signal, _update, ctx) =>
      runPromise(
        Effect.gen(function* () {
          const asked = Option.getOrUndefined(decodeAsk(params));

          if (!asked)
            return failed(
              `Pass a reason and 1 to ${credentialRequestLimit} credentials, each with a label and a name in capital letters, digits and underscores, like STRIPE_API_KEY.`,
            );

          const names = asked.credentials.map(({ name }) => name);
          const reserved = names.find(isReserved);

          if (reserved) return failed(`${reserved} is a system variable. Choose a specific name.`);
          if (new Set(names).size !== names.length) return failed("Give each credential its name.");

          const saved = new Set((yield* attempt(() => credentials.list())).map(({ name }) => name));

          const wanted = asked.credentials.filter(
            ({ name }) => asked.replace === true || !saved.has(name),
          );

          if (wanted.length === 0)
            return answered(
              `The user already saved ${names.join(" and ")}, so Chef didn't ask again. ${usage(names)} If the service rejects it, call this again with replace set to true.`,
            );

          const fields = wanted.map(({ name, label }) => ({
            name,
            label: label.trim(),
            saved: saved.has(name),
          }));

          const decision = yield* attempt(() =>
            ask({
              toolName: requestCredentialToolName,
              input: JSON.stringify(asked),
              callId: toolCallId,
              credentials: { reason: asked.reason.trim(), fields },
              signal: signal ?? new AbortController().signal,
            }),
          );

          if (decision.decision === "deny") {
            interrupted(decision, () => ctx.abort());

            return answered(
              `${decision.message ?? "The user denied this request."} You don't have ${wanted.map(({ name }) => name).join(" and ")}. Don't ask for it in the chat: continue without it, or tell the user what you can't do.`,
            );
          }

          return answered(`The user saved ${names.join(" and ")}. ${usage(names)}`);
        }),
      ),
  },
  {
    name: listCredentialsToolName,
    label: "List credentials",
    description:
      "List the names of the credentials the user saved for you. It never shows a value. Use a saved one before you request another.",
    promptSnippet: "List the credentials saved for you, by name.",
    parameters: { type: "object", additionalProperties: false, properties: {} },
    execute: () =>
      runPromise(
        attempt(() => credentials.list()).pipe(
          Effect.map((saved) =>
            answered(
              saved.length === 0
                ? `No credentials are saved for you. Ask for one with ${requestCredentialToolName}.`
                : `${JSON.stringify(saved.map(({ name, label }) => ({ name, label })))}\n${usage([saved[0]!.name])}`,
            ),
          ),
        ),
      ),
  },
];

const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));

const unchecked =
  "Chef couldn't check this result for saved credentials, so it hid the result. Try again.";

export const hideCredentials =
  (credentials: AgentCredentials): PiExtension =>
  (pi) => {
    const hide = async (event: PiToolResult) => {
      const redactor = await credentials.redactor();

      if (redactor.empty) return undefined;

      const json = (value: PiToolResult["details"]) =>
        value === undefined
          ? undefined
          : redactor.json(decodeJson(JSON.stringify(value) ?? "null"));

      return {
        content: event.content.map((part) =>
          part.type === "text" ? { ...part, text: redactor.text(part.text) } : part,
        ),
        details: json(event.details),
        structuredContent: json(event.structuredContent),
      };
    };

    pi.on("tool_result", (event) =>
      hide(event).catch(() => ({ ...failed(unchecked), details: null })),
    );
  };

export const credentialGuidance = `## Secrets
When you need an API key, a token, a password or another secret, call ${listCredentialsToolName}, then ${requestCredentialToolName} for what is missing. The user enters it in a secure form and you use it as an environment variable, without seeing it. Never ask for a secret in the chat, and never print, encode or write a saved one to a file the user didn't ask for.`;
