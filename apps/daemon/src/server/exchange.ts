import type { Command, Response } from "@chef/protocol";
import type { Effect } from "effect";

import type { ConnectionAccess } from "../remote/access";
import type { Services } from "./services";

export interface Exchange {
  readonly id: string;
  readonly connection: ConnectionAccess;
  readonly send: (response: Response) => void;
}

export const sent = "sent" as const;
export const changed = "changed" as const;

export type Outcome =
  | typeof sent
  | typeof changed
  | { readonly created: "project"; readonly projectId: string }
  | { readonly created: "draft"; readonly draftId: string };

export const createdProject = (projectId: string): Outcome => ({ created: "project", projectId });
export const createdDraft = (draftId: string): Outcome => ({ created: "draft", draftId });

export type CommandOf<Type extends Command["type"]> = Extract<Command, { type: Type }>;

export type Handler<Handled extends Command> = (
  services: Services,
  exchange: Exchange,
  command: Handled,
) => Effect.Effect<Outcome, unknown>;

export const commandsOf = <Type extends Command["type"]>(types: ReadonlyArray<Type>) => {
  const handled: ReadonlySet<string> = new Set(types);

  return (command: Command): command is CommandOf<Type> => handled.has(command.type);
};
