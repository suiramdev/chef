import type { Response } from "@chef/protocol";
import { Effect, Match } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "ai-reviews",
  "start-ai-review",
  "stop-ai-review",
  "answer-ai-review",
  "dismiss-ai-finding",
  "publish-ai-review",
  "mark-ai-findings-published",
  "assign-ai-findings",
] as const;

export const isAiReviewCommand = commandsOf(types);

export const aiReviewCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { aiReviews },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "ai-reviews") {
      const reviews = yield* attempt(() => aiReviews.list(command.item));

      send({ id, type: "ai-reviews", reviews });

      return sent;
    }

    const review = yield* attempt(() =>
      Match.value(command).pipe(
        Match.when({ type: "start-ai-review" }, (start) => aiReviews.start(start)),
        Match.when({ type: "stop-ai-review" }, ({ reviewId }) => aiReviews.stop(reviewId)),
        Match.when({ type: "answer-ai-review" }, ({ reviewId, approvalId, decision }) =>
          aiReviews.answer(reviewId, approvalId, decision),
        ),
        Match.when({ type: "dismiss-ai-finding" }, ({ reviewId, findingId, reason }) =>
          aiReviews.dismiss(reviewId, findingId, reason),
        ),
        Match.when({ type: "publish-ai-review" }, (publication) => aiReviews.publish(publication)),
        Match.when({ type: "mark-ai-findings-published" }, ({ reviewId, findingIds }) =>
          aiReviews.markPublished(reviewId, findingIds),
        ),
        Match.when({ type: "assign-ai-findings" }, ({ reviewId, findingIds, missionId }) =>
          aiReviews.assign(reviewId, findingIds, missionId),
        ),
        Match.exhaustive,
      ),
    );

    send({ id, type: "ai-review", review } satisfies Response);

    return sent;
  });
