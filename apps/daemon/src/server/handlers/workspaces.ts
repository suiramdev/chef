import { Effect } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import { readWorkspaceChanges } from "../../workspaces/changes";
import { readWorkspaceFileDiff } from "../../workspaces/file-diff";
import { listWorkspaceFiles } from "../../workspaces/file-search";
import { runWorkspaceGit } from "../../workspaces/git-actions";
import { changed, commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "workspace-changes",
  "workspace-file-diff",
  "workspace-git",
  "search-files",
  "open-diff",
  "select-diff-file",
] as const;

export const isWorkspaceCommand = commandsOf(types);

export const workspaceCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, shutdown },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (
      command.type === "workspace-changes" ||
      command.type === "workspace-file-diff" ||
      command.type === "workspace-git"
    ) {
      const mission = (yield* attempt(() => store.snapshot())).missions.find(
        (item) => item.id === command.missionId,
      );

      const workspace = mission?.workspaces.find(
        (item) => item.repositoryId === command.repositoryId,
      );

      if (!workspace)
        return yield* Effect.fail(
          new RepositoryError("This Mission has no such Repository workspace."),
        );

      if (command.type === "workspace-changes" || command.type === "workspace-git") {
        const changes = yield* attempt(() =>
          command.type === "workspace-git"
            ? runWorkspaceGit(workspace, command.action, shutdown)
            : readWorkspaceChanges(workspace, shutdown),
        );

        send({ id, type: "workspace-changes", changes });
      } else {
        const diff = yield* attempt(() =>
          readWorkspaceFileDiff(workspace, command.path, command.staged, shutdown),
        );

        send({ id, type: "workspace-file-diff", diff });
      }

      return sent;
    }

    if (command.type === "search-files") {
      const snapshot = yield* attempt(() => store.snapshot());
      const project = snapshot.projects.find((item) => item.id === command.projectId);

      if (!project)
        return yield* Effect.fail(new RepositoryError("This project no longer exists."));

      const mission =
        command.missionId === null
          ? null
          : snapshot.missions.find(
              (item) => item.id === command.missionId && item.projectId === project.id,
            );

      if (mission === undefined)
        return yield* Effect.fail(new RepositoryError("This Mission no longer exists."));

      const roots = project.repositories.map((repository) => ({
        repositoryId: repository.id,
        path:
          mission?.workspaces.find((workspace) => workspace.repositoryId === repository.id)
            ?.workspacePath ?? repository.repositoryPath,
      }));

      const files = yield* attempt(() => listWorkspaceFiles(roots, command.query));
      send({ id, type: "files", files });

      return sent;
    }

    if (command.type === "open-diff") {
      yield* attempt(() => store.openDiffSession(command.missionId, command.repositoryId));
    } else {
      yield* attempt(() => store.selectDiffFile(command.sessionId, command.file));
    }

    return changed;
  });
