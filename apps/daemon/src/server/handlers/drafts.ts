import { Effect } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import { changed, commandsOf, createdDraft, type CommandOf, type Handler } from "../exchange";

const types = ["create-draft", "update-draft", "delete-draft"] as const;

export const isDraftCommand = commandsOf(types);

export const draftCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, draftAssistant },
  _exchange,
  command,
) =>
  Effect.gen(function* () {
    let createdDraftId: string | undefined;

    if (command.type === "create-draft") {
      const { type: _, projectId, ...draft } = command;
      const created = yield* attempt(() => store.createDraft({ ...draft, projectId }));

      if (!created)
        return yield* Effect.fail(
          new RepositoryError("This project no longer exists or is archived.", "project"),
        );

      createdDraftId = created;
    } else {
      const updated = yield* attempt(() =>
        command.type === "update-draft"
          ? store.updateDraft(command.draftId, command)
          : store.deleteDraft(command.draftId),
      );

      if (!updated) return yield* Effect.fail(new RepositoryError("This draft no longer exists."));

      if (command.type === "delete-draft") draftAssistant.forget(command.draftId);
    }

    return createdDraftId ? createdDraft(createdDraftId) : changed;
  });
