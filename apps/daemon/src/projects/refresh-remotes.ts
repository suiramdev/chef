import type { Database } from "@chef/database";
import { remoteKey, type Project, type Repository } from "@chef/domain";
import { Effect, Option } from "effect";

import { attempt, runPromise } from "../shared/errors";
import { followRename, inspectRepository } from "./repositories";

type RemoteStore = Pick<Database, "relocateRepository"> & {
  snapshot(): Promise<{ readonly projects: ReadonlyArray<Project> }>;
};

const readCurrent = ({ repositoryPath, provider }: Repository) =>
  attempt(() => inspectRepository(repositoryPath)).pipe(
    Effect.map((checkout) => ({ ...checkout, provider: checkout.provider ?? provider })),
    Effect.flatMap(followRename),
    Effect.option,
  );

export function refreshRepositoryRemotes(
  store: RemoteStore,
  signal: AbortSignal,
): Promise<boolean> {
  return runPromise(
    Effect.gen(function* () {
      const { projects } = yield* attempt(() => store.snapshot());
      const repositories = projects.flatMap((project) =>
        project.archivedAt === null
          ? project.repositories.map((repository) => ({ projectId: project.id, repository }))
          : [],
      );

      const updated = yield* Effect.forEach(
        repositories,
        ({ projectId, repository }) =>
          Effect.gen(function* () {
            const current = Option.getOrUndefined(yield* readCurrent(repository));

            if (signal.aborted || !current?.remoteUrl) return false;
            if (
              repository.remoteUrl &&
              remoteKey(repository.remoteUrl) === remoteKey(current.remoteUrl)
            )
              return false;

            const result = yield* attempt(() =>
              store.relocateRepository(projectId, repository.id, {
                ...current,
                name: repository.name,
              }),
            );

            return result === "relocated";
          }),
        { concurrency: 4 },
      );

      return updated.includes(true);
    }),
  );
}
