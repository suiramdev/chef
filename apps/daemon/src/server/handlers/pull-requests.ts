import { Effect } from "effect";

import {
  createPullRequest,
  mergePullRequest,
  pullRequestBranches,
  updatePullRequest,
} from "../../forge/pull-request-actions";
import { missionPullRequests } from "../../forge/pull-requests";
import { RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "mission-pull-requests",
  "create-pull-request",
  "update-pull-request",
  "merge-pull-request",
  "pull-request-branches",
] as const;

export const isPullRequestCommand = commandsOf(types);

export const pullRequestCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, shutdown },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    const snapshot = yield* attempt(() => store.snapshot());
    const mission = snapshot.missions.find((item) => item.id === command.missionId);

    if (!mission) return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

    const repositories =
      snapshot.projects.find((item) => item.id === mission.projectId)?.repositories ?? [];

    if (command.type === "create-pull-request") {
      const pullRequest = yield* attempt(() =>
        createPullRequest(mission, repositories, command, shutdown),
      );

      send({
        id,
        type: "pull-request-created",
        repositoryId: command.repositoryId,
        pullRequest,
      });

      return sent;
    }

    if (command.type === "update-pull-request" || command.type === "merge-pull-request") {
      const pullRequest = yield* attempt(() =>
        command.type === "update-pull-request"
          ? updatePullRequest(mission, repositories, command, shutdown)
          : mergePullRequest(mission, repositories, command, shutdown),
      );

      send({
        id,
        type: "pull-request-updated",
        repositoryId: command.repositoryId,
        pullRequest,
      });

      return sent;
    }

    if (command.type === "pull-request-branches") {
      const branches = yield* attempt(() =>
        pullRequestBranches(mission, repositories, command, shutdown),
      );

      send({ id, type: "pull-request-branches", branches });

      return sent;
    }

    const pullRequests = yield* attempt(() => missionPullRequests(mission, repositories, shutdown));

    send({ id, type: "mission-pull-requests", missionId: mission.id, pullRequests });

    return sent;
  });
