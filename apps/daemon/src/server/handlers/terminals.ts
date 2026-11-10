import { Effect } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "open-terminal",
  "attach-terminal",
  "terminal-input",
  "terminal-resize",
  "terminate-terminal",
] as const;

export const isTerminalCommand = commandsOf(types);

export const terminalCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { terminals },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "open-terminal") {
      const session = yield* attempt(() =>
        terminals.open(command.missionId, command.cols, command.rows, command.repositoryId),
      );

      send({ id, type: "terminal-opened", session });

      return sent;
    }

    if (command.type === "attach-terminal") {
      const replay = yield* attempt(() =>
        terminals.attach(command.sessionId, command.after, command.through),
      );

      send({ id, type: "terminal-replay", replay });

      return sent;
    }

    yield* attempt(async () => {
      if (command.type === "terminal-input") terminals.input(command.sessionId, command.data);
      else if (command.type === "terminal-resize")
        terminals.resize(command.sessionId, command.cols, command.rows);
      else await terminals.terminate(command.sessionId);
    });

    send({ id, type: "terminal-ack" });

    return sent;
  });
