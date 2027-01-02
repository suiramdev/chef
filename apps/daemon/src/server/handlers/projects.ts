import { join } from "node:path";

import { projectFolderName, remoteKey } from "@chef/domain";
import { Effect } from "effect";

import { repositoryBranches } from "../../missions/branches";
import { busyMissionIds } from "../../missions/deletion";
import { refusedFile } from "../../missions/worktree-setup";
import { withRepositories } from "../../projects/clone";
import { followRename, inspectRepository, RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import {
  changed,
  commandsOf,
  createdProject,
  sent,
  type CommandOf,
  type Handler,
} from "../exchange";

const types = [
  "repository-branches",
  "create-project",
  "rename-project",
  "attach-repositories",
  "relocate-repository",
  "set-repository-base-branch",
  "set-repository-worktree-setup",
  "set-project-image",
  "set-project-archived",
  "delete-project",
  "select-project",
] as const;

export const isProjectCommand = commandsOf(types);

export const projectCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { store, projectsDir, shutdown, deletion, readSnapshot },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "repository-branches") {
      const repository = (yield* attempt(() => store.snapshot())).projects
        .find((item) => item.id === command.projectId)
        ?.repositories.find((item) => item.id === command.repositoryId);

      if (!repository)
        return yield* Effect.fail(
          new RepositoryError("This Repository no longer belongs to the Project."),
        );

      const listed = yield* attempt(() =>
        repositoryBranches(repository.repositoryPath, shutdown, {
          local: command.local,
        }),
      );

      send({ id, type: "repository-branches", repositoryId: repository.id, ...listed });

      return sent;
    }

    let createdProjectId: string | undefined;

    if (command.type === "create-project") {
      const name = command.name;

      if (command.sources.length > 0)
        yield* attempt(() =>
          withRepositories(
            command.sources,
            join(projectsDir, projectFolderName(name)),
            async (repositories) => {
              createdProjectId = await store.createProject(name, repositories);
            },
            shutdown,
          ),
        );
      else createdProjectId = yield* attempt(() => store.createProject(name, []));
    } else if (command.type === "rename-project") {
      yield* attempt(() => store.renameProject(command.projectId, command.name));
    } else if (command.type === "attach-repositories") {
      const project = (yield* attempt(() => store.snapshot())).projects.find(
        (item) => item.id === command.projectId,
      );

      if (!project)
        return yield* Effect.fail(new RepositoryError("This project no longer exists."));

      yield* attempt(() =>
        withRepositories(
          command.sources,
          join(projectsDir, projectFolderName(project.name)),
          (repositories) => store.attachRepositories(command.projectId, repositories),
          shutdown,
        ),
      );
    } else if (command.type === "relocate-repository") {
      const current = (yield* attempt(() => store.snapshot())).projects
        .find((item) => item.id === command.projectId)
        ?.repositories.find((item) => item.id === command.repositoryId);

      if (!current)
        return yield* Effect.fail(
          new RepositoryError("This repository is no longer in the project."),
        );

      const checkout = yield* attempt(() => inspectRepository(command.path));
      const inspected =
        current.remoteUrl &&
        checkout.remoteUrl &&
        remoteKey(current.remoteUrl) !== remoteKey(checkout.remoteUrl)
          ? yield* followRename(checkout).pipe(Effect.orElseSucceed(() => checkout))
          : checkout;

      const sameRemote =
        current.remoteUrl !== null &&
        inspected.remoteUrl !== null &&
        remoteKey(current.remoteUrl) === remoteKey(inspected.remoteUrl);

      if (current.remoteUrl && inspected.remoteUrl && !sameRemote)
        return yield* Effect.fail(
          new RepositoryError(
            `This checkout's origin is ${inspected.remoteUrl}, not ${current.remoteUrl}. Add it as a new repository instead.`,
            "source",
          ),
        );

      const relocated = yield* attempt(() =>
        store.relocateRepository(
          command.projectId,
          current.id,
          sameRemote
            ? {
                ...inspected,
                name: current.name,
                provider: current.provider ?? inspected.provider,
                owner: current.owner ?? inspected.owner,
                avatarUrl: current.avatarUrl,
              }
            : inspected,
        ),
      );

      if (relocated === "missing")
        return yield* Effect.fail(
          new RepositoryError("This repository is no longer in the project."),
        );

      if (relocated === "duplicate")
        return yield* Effect.fail(
          new RepositoryError(
            "This checkout is already in the project as another repository.",
            "source",
          ),
        );
    } else if (command.type === "set-repository-base-branch") {
      if (
        !(yield* attempt(() =>
          store.setRepositoryBaseBranch(command.projectId, command.repositoryId, command.branch),
        ))
      )
        return yield* Effect.fail(
          new RepositoryError("This repository is no longer in the project."),
        );
    } else if (command.type === "set-repository-worktree-setup") {
      const missing = new RepositoryError("This repository is no longer in the project.");
      const repository = (yield* attempt(() => store.snapshot())).projects
        .find((item) => item.id === command.projectId)
        ?.repositories.find((item) => item.id === command.repositoryId);

      if (!repository) return yield* Effect.fail(missing);

      for (const file of command.setup?.files ?? []) {
        const problem = yield* attempt(() => refusedFile(repository.repositoryPath, file));

        if (problem) return yield* Effect.fail(new RepositoryError(problem));
      }

      if (
        !(yield* attempt(() =>
          store.setRepositoryWorktreeSetup(command.projectId, command.repositoryId, command.setup),
        ))
      )
        return yield* Effect.fail(missing);
    } else if (command.type === "set-project-image") {
      if (!(yield* attempt(() => store.setProjectImage(command.projectId, command.image))))
        return yield* Effect.fail(new RepositoryError("This project no longer exists."));
    } else if (command.type === "set-project-archived") {
      if (!(yield* attempt(() => store.setProjectArchived(command.projectId, command.archived))))
        return yield* Effect.fail(new RepositoryError("This project no longer exists."));
    } else if (command.type === "delete-project") {
      const snapshot = yield* attempt(readSnapshot);
      const project = snapshot.projects.find((item) => item.id === command.projectId);

      if (!project)
        return yield* Effect.fail(new RepositoryError("This project no longer exists."));

      const missions = snapshot.missions.filter((mission) => mission.projectId === project.id);

      const busyMissions = busyMissionIds(snapshot);
      const busy = new RepositoryError(
        "An agent or terminal is still running in this project. Stop it, then delete the project.",
      );

      if (missions.some((mission) => busyMissions.has(mission.id))) return yield* Effect.fail(busy);

      const deleted = yield* deletion.deleteMissions(
        missions.map((mission) => mission.id),
        async () => {
          const deleted = await store.deleteProject(project.id);

          return deleted.status === "deleted"
            ? deleted
            : { ...deleted, missionIds: [], attachmentIds: [] };
        },
      );

      if (deleted.status !== "deleted")
        return yield* Effect.fail(
          deleted.status === "busy" ? busy : new RepositoryError("This project no longer exists."),
        );
    } else {
      yield* attempt(() => store.selectProject(command.projectId));
    }

    return createdProjectId ? createdProject(createdProjectId) : changed;
  });
