import type { TeamLink } from "@chef/protocol";
import { Effect, Match } from "effect";
import { log } from "evlog";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = ["team-link", "link-team", "unlink-team"] as const;

export const isTeamLinkCommand = commandsOf(types);

export const teamLinkCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { remote: { teamLinks } },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    const link = yield* attempt(() =>
      Match.value(command).pipe(
        Match.withReturnType<Promise<TeamLink | null>>(),
        Match.when({ type: "team-link" }, () => teamLinks.current()),
        Match.when({ type: "link-team" }, async ({ team }) => {
          const linked = await teamLinks.link(team);

          log.info({ action: "Chef server linked to a team", teamId: linked.id });

          return linked;
        }),
        Match.when({ type: "unlink-team" }, async () => {
          await teamLinks.unlink();
          log.info({ action: "Chef server unlinked from its team" });

          return null;
        }),
        Match.exhaustive,
      ),
    );

    send({ id, type: "team-link", link });

    return sent;
  });
