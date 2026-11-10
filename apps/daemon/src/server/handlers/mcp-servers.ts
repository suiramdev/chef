import { Effect } from "effect";

import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "list-mcp-servers",
  "create-mcp-server",
  "update-mcp-server",
  "remove-mcp-server",
  "set-mcp-server-enabled",
  "check-mcp-server",
  "sign-in-mcp-server",
  "cancel-mcp-server-sign-in",
  "sign-out-mcp-server",
] as const;

export const isMcpServerCommand = commandsOf(types);

export const mcpServerCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { mcpServers },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "list-mcp-servers") {
      send({ id, type: "mcp-servers", mcpServers: yield* attempt(() => mcpServers.list()) });

      return sent;
    }

    if (command.type === "create-mcp-server") {
      const { type: _, ...input } = command;
      yield* attempt(() => mcpServers.create(input));
    } else if (command.type === "update-mcp-server") {
      const { type: _, ...input } = command;
      yield* attempt(() => mcpServers.update(input));
    } else if (command.type === "remove-mcp-server") {
      yield* attempt(() => mcpServers.remove(command.name));
    } else if (command.type === "set-mcp-server-enabled") {
      yield* attempt(() => mcpServers.setEnabled(command.name, command.enabled));
    } else if (command.type === "check-mcp-server") {
      mcpServers.check(command.name);
    } else if (command.type === "sign-in-mcp-server") {
      yield* attempt(() => mcpServers.signIn(command.name));
    } else if (command.type === "cancel-mcp-server-sign-in") {
      mcpServers.cancelSignIn(command.name);
    } else {
      yield* attempt(() => mcpServers.signOut(command.name));
    }

    return changed;
  });
