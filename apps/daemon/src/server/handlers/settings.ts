import { Effect } from "effect";

import { attempt } from "../../shared/errors";
import { changed, commandsOf, type CommandOf, type Handler } from "../exchange";

const types = ["rename-machine", "set-rephrase-settings", "set-thread-settings"] as const;

export const isSettingCommand = commandsOf(types);

export const settingCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, pullRequestWatcher, keepAwake },
  _exchange,
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "rename-machine") {
      yield* attempt(() => store.renameMachine(command.name));
    } else if (command.type === "set-rephrase-settings") {
      yield* attempt(() => store.setRephraseSettings(command.settings));
    } else {
      yield* attempt(() => store.setThreadSettings(command.settings));
      pullRequestWatcher.poke();
      void keepAwake.refresh();
    }

    return changed;
  });
