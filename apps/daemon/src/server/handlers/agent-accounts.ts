import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "agent-account-models",
  "agent-account-providers",
  "sign-out-agent-account-provider",
  "refresh-provider-usage",
  "update-provider-account",
  "order-provider-accounts",
  "save-custom-agent",
  "remove-custom-agent",
  "agent-account-status",
  "start-agent-account-login",
  "answer-agent-account-login-prompt",
  "cancel-agent-account-login",
  "set-agent-account-models",
  "set-agent-account-default",
  "set-agent-account-title-model",
  "set-agent-account-exploration-model",
  "set-agent-account-auto-effort-ceiling",
  "set-agent-account-fallbacks",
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
      command.type === "sign-out-agent-account-provider" ||
      command.type === "refresh-provider-usage" ||
      command.type === "update-provider-account" ||
      command.type === "order-provider-accounts" ||
      command.type === "save-custom-agent" ||
      command.type === "remove-custom-agent"
    ) {
      const providers = yield* Match.value(command).pipe(
        Match.when({ type: "agent-account-providers" }, ({ agentAccountId }) =>
          attempt(() => accounts.providers(agentAccountId)),
        ),
        Match.when({ type: "refresh-provider-usage" }, ({ agentAccountId }) =>
          attempt(() => accounts.refreshUsage(agentAccountId)),
        ),
        Match.when(
          { type: "sign-out-agent-account-provider" },
          ({ agentAccountId, providerId, accountId }) =>
            attempt(() => accounts.signOutProvider(agentAccountId, providerId, accountId)),
        ),
        Match.when(
          { type: "update-provider-account" },
          ({ agentAccountId, accountId, name, paused }) =>
            attempt(() =>
              accounts.updateProviderAccount(agentAccountId, accountId, { name, paused }),
            ),
        ),
        Match.when(
          { type: "order-provider-accounts" },
          ({ agentAccountId, providerId, accountIds }) =>
            attempt(() => accounts.orderProviderAccounts(agentAccountId, providerId, accountIds)),
        ),
        Match.when({ type: "save-custom-agent" }, ({ agentAccountId, ...agent }) =>
          attempt(() => accounts.saveCustomAgent(agentAccountId, agent)),
        ),
        Match.when({ type: "remove-custom-agent" }, ({ agentAccountId, providerId }) =>
          attempt(() => accounts.removeCustomAgent(agentAccountId, providerId)),
        ),
        Match.exhaustive,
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
        Match.when({ type: "start-agent-account-login" }, ({ agentAccountId, provider, account }) =>
          attempt(() => logins.start(agentAccountId, { ...provider, account })),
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
    } else if (command.type === "set-agent-account-exploration-model") {
      yield* attempt(() => accounts.setExplorationModel(command.agentAccountId, command.model));
    } else if (command.type === "set-agent-account-fallbacks") {
      yield* attempt(() => accounts.setFallbacks(command.agentAccountId, command.fallbacks));
    } else {
      yield* attempt(() => accounts.setAutoEffortCeiling(command.agentAccountId, command.ceiling));
    }

    return changed;
  });
