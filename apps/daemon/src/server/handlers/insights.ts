import { Effect } from "effect";

import { activityDays, activitySince } from "../../insights/activity";
import { spending } from "../../insights/spending";
import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = ["activity", "spending"] as const;

export const isInsightCommand = commandsOf(types);

export const insightCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "activity") {
      const since = activitySince();
      const events = yield* attempt(() =>
        store.activityEvents(command.projectId, since, command.botId ?? null),
      );

      send({ id, type: "activity", days: activityDays(events, since) });

      return sent;
    }

    const usage = yield* attempt(() => store.generationUsage());
    const { missions } = yield* attempt(() => store.snapshot());
    const names = new Map(missions.map((mission) => [mission.id, mission.name]));

    send({ id, type: "spending", spending: spending(usage, names) });

    return sent;
  });
