import { Effect } from "effect";

import { CredentialError } from "../../agents/credentials";
import { attempt } from "../../shared/errors";
import { changed, commandsOf, type CommandOf, type Handler } from "../exchange";

const types = [
  "rename-machine",
  "set-rephrase-settings",
  "set-thread-settings",
  "save-credential",
  "update-credential",
  "delete-credential",
] as const;

export const isSettingCommand = commandsOf(types);

export const settingCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, bots, credentials, pullRequestWatcher, keepAwake },
  _exchange,
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "rename-machine") {
      yield* attempt(() => store.renameMachine(command.name));
    } else if (command.type === "set-rephrase-settings") {
      yield* attempt(() => store.setRephraseSettings(command.settings));
    } else if (command.type === "save-credential" || command.type === "update-credential") {
      const agents = yield* attempt(() => bots.list());
      const known = new Set(["all", "assistant", ...agents.map((agent) => agent.id)]);

      if (!command.holderIds.every((holderId) => known.has(holderId)))
        return yield* Effect.fail(new CredentialError("One of these agents no longer exists."));

      yield* attempt(() =>
        command.type === "save-credential"
          ? credentials.add(command)
          : credentials.update(command.credentialId, command),
      );
    } else if (command.type === "delete-credential") {
      yield* attempt(() => credentials.remove(command.credentialId));
    } else {
      yield* attempt(() => store.setThreadSettings(command.settings));
      pullRequestWatcher.poke();
      void keepAwake.refresh();
    }

    return changed;
  });
