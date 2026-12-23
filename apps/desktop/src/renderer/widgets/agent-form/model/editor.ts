import { botAvatar, type AgentAvatarId, type Bot } from "@chef/domain";

import { RequestError, useDesktopState } from "../../../shared/api";

export type AgentDraft = Pick<
  Bot,
  | "name"
  | "title"
  | "description"
  | "instructions"
  | "model"
  | "effort"
  | "approvalMode"
  | "availability"
  | "skills"
  | "mcpServers"
> & { avatar: AgentAvatarId };

export type TextField = "name" | "title" | "description" | "instructions";

export interface AgentEditor {
  readonly id: string;
  readonly value: AgentDraft;
  readonly autosaves: boolean;
  readonly disabled: boolean;
  readonly problems: Partial<Record<TextField, string>>;
  change(patch: Partial<AgentDraft>): void;
  type(field: TextField, text: string): void;
  commit(field: TextField): void;
}

export const requiredText: Partial<Record<TextField, string>> = {
  name: "Give this agent a name.",
  title: "Give this agent a title, for example Software developer.",
};

export const same = <T>(left: T, right: T) => JSON.stringify(left) === JSON.stringify(right);

export const failedField = (failure: Error): "name" | "title" | undefined =>
  failure instanceof RequestError && (failure.field === "name" || failure.field === "title")
    ? failure.field
    : undefined;

export function useTakenAvatars(agentId?: string) {
  const { view } = useDesktopState();

  return view.status === "ready"
    ? view.snapshot.bots.flatMap((bot) =>
        bot.id === agentId || bot.archivedAt !== null ? [] : [botAvatar(bot)],
      )
    : [];
}
