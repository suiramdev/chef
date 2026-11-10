import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "agent-account-models",
  "agent-account-providers",
  "sign-out-agent-account-provider",
  "agent-account-status",
  "start-agent-account-login",
  "answer-agent-account-login-prompt",
  "cancel-agent-account-login",
  "set-agent-account-models",
  "set-agent-account-default",
  "set-agent-account-title-model",
  "set-agent-account-auto-effort-ceiling",
] as const;

export const isAgentAccountCommand = commandsOf(types);

export const agentAccountCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { accounts, logins, shutdown },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "agent-account-models") {
      const models = yield* attempt(() => accounts.models(command.agentAccountId, shutdown));

      send({ id, type: "agent-account-models", models });

      return sent;
    }

    if (
      command.type === "agent-account-providers" ||
      command.type === "sign-out-agent-account-provider"
    ) {
      const providers = yield* attempt(() =>
        command.type === "agent-account-providers"
          ? accounts.providers(command.agentAccountId)
          : accounts.signOutProvider(command.agentAccountId, command.providerId),
      );

      send({ id, type: "agent-account-providers", providers });

      return sent;
    }

    if (command.type === "agent-account-status") {
      const status = yield* attempt(() => accounts.status(command.agentAccountId));
      send({ id, type: "agent-account-status", status });

      return sent;
    }

    if (
      command.type === "start-agent-account-login" ||
      command.type === "answer-agent-account-login-prompt" ||
      command.type === "cancel-agent-account-login"
    ) {
      const login = yield* Match.value(command).pipe(
        Match.when({ type: "start-agent-account-login" }, ({ agentAccountId, provider }) =>
          attempt(() => logins.start(agentAccountId, provider)),
        ),
        Match.when(
          { type: "answer-agent-account-login-prompt" },
          ({ agentAccountId, promptId, value }) =>
            attempt(async () => logins.answer(agentAccountId, promptId, value)),
        ),
        Match.when({ type: "cancel-agent-account-login" }, ({ agentAccountId }) =>
          attempt(() => logins.cancel(agentAccountId)),
        ),
        Match.exhaustive,
      );

      send({ id, type: "agent-account-login", login });

      return sent;
    }

    if (command.type === "set-agent-account-models") {
      yield* attempt(() => accounts.setModels(command.agentAccountId, command.models));
    } else if (command.type === "set-agent-account-default") {
      yield* attempt(() =>
        accounts.setDefault(
          command.agentAccountId,
          command.model,
          command.effort,
          command.effortAuto ?? false,
        ),
      );
    } else if (command.type === "set-agent-account-title-model") {
      yield* attempt(() => accounts.setTitleModel(command.agentAccountId, command.model));
    } else {
      yield* attempt(() => accounts.setAutoEffortCeiling(command.agentAccountId, command.ceiling));
    }

    return changed;
  });
