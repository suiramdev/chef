import { Effect, Exit, Match } from "effect";

import { RepositoryError } from "../../projects/repositories";
import { attempt } from "../../shared/errors";
import { SkillError, skillCatalog, skillLocation } from "../../skills/catalog";
import { installSkills, removeSkill, updateSkills } from "../../skills/cli";
import {
  availableSkills,
  catalogDiscovery,
  missionSkillDirectories,
  skillSummaries,
} from "../../skills/context";
import {
  addSkillFolder,
  createSkill,
  deleteSkill,
  readSkillDocument,
  updateSkill,
} from "../../skills/documents";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "skill-catalog",
  "read-skill",
  "create-skill",
  "update-skill",
  "delete-skill",
  "install-skill",
  "add-skill-folder",
  "update-skills",
  "remove-skill",
  "set-skill-enabled",
  "pi-extension-catalog",
  "set-pi-extension-enabled",
  "install-pi-package",
  "remove-pi-package",
  "update-pi-packages",
  "check-pi-package-updates",
  "list-skills",
] as const;

export const isSkillCommand = commandsOf(types);

export const skillCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { dataDir, store, piExtensions, refreshSessions, shutdown },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (
      command.type === "skill-catalog" ||
      command.type === "read-skill" ||
      command.type === "create-skill" ||
      command.type === "update-skill" ||
      command.type === "delete-skill" ||
      command.type === "install-skill" ||
      command.type === "add-skill-folder" ||
      command.type === "update-skills" ||
      command.type === "remove-skill" ||
      command.type === "set-skill-enabled"
    ) {
      const location = skillLocation(dataDir);
      const signal = shutdown;

      if (command.type === "read-skill") {
        const document = yield* attempt(() => readSkillDocument(location, command.name));
        send({ id, type: "skill-document", document });

        return sent;
      }

      // SAFETY: the skills CLI may already have changed some skills when it fails.
      const partial =
        command.type === "install-skill" ||
        command.type === "update-skills" ||
        command.type === "remove-skill";

      if (command.type === "set-skill-enabled") {
        const current = yield* attempt(async () =>
          skillCatalog(location, await catalogDiscovery(store)),
        );

        if (!current.skills.some((skill) => skill.directory === command.directory))
          return yield* Effect.fail(
            new SkillError(
              "No skill lives in this folder anymore. Refresh the list and try again.",
            ),
          );

        yield* attempt(() => store.setSkillEnabled(command.directory, command.enabled));
        refreshSessions();
      } else if (command.type !== "skill-catalog")
        yield* attempt(() =>
          Match.value(command).pipe(
            Match.when({ type: "create-skill" }, (input) => createSkill(location, input)),
            Match.when({ type: "update-skill" }, (input) => updateSkill(location, input)),
            Match.when({ type: "delete-skill" }, ({ name }) => deleteSkill(location, name)),
            Match.when({ type: "install-skill" }, ({ source }) =>
              installSkills(location, source, signal),
            ),
            Match.when({ type: "add-skill-folder" }, ({ path }) => addSkillFolder(location, path)),
            Match.when({ type: "update-skills" }, ({ names }) =>
              updateSkills(location, names, signal),
            ),
            Match.when({ type: "remove-skill" }, ({ name }) => removeSkill(location, name, signal)),
            Match.exhaustive,
          ),
        ).pipe(
          Effect.onExit((exit) =>
            Effect.sync(() => {
              if (partial || Exit.isSuccess(exit)) refreshSessions();
            }),
          ),
        );

      const catalog = yield* attempt(async () =>
        skillCatalog(location, await catalogDiscovery(store)),
      );

      send({ id, type: "skill-catalog", catalog });

      return sent;
    }

    if (command.type !== "list-skills") {
      const changes =
        command.type !== "pi-extension-catalog" && command.type !== "check-pi-package-updates";

      const catalog = yield* attempt(() =>
        Match.value(command).pipe(
          Match.when({ type: "pi-extension-catalog" }, () => piExtensions.catalog()),
          Match.when({ type: "check-pi-package-updates" }, () => piExtensions.checkForUpdates()),
          Match.when({ type: "set-pi-extension-enabled" }, ({ path, enabled }) =>
            piExtensions.setEnabled(path, enabled),
          ),
          Match.when({ type: "install-pi-package" }, ({ source }) => piExtensions.install(source)),
          Match.when({ type: "remove-pi-package" }, ({ source, deleteData }) =>
            piExtensions.remove(source, deleteData),
          ),
          Match.when({ type: "update-pi-packages" }, ({ sources }) => piExtensions.update(sources)),
          Match.exhaustive,
        ),
      ).pipe(
        Effect.onExit((exit) =>
          Effect.sync(() => {
            if (changes && (command.type !== "set-pi-extension-enabled" || Exit.isSuccess(exit)))
              refreshSessions();
          }),
        ),
      );

      send({ id, type: "pi-extension-catalog", catalog });

      return sent;
    }

    const scope = command.scope;
    const snapshot = scope === undefined ? null : yield* attempt(() => store.snapshot());
    const project =
      scope?.type === "project"
        ? snapshot?.projects.find((item) => item.id === scope.projectId)
        : undefined;

    if (scope?.type === "project" && !project)
      return yield* Effect.fail(new RepositoryError("This project no longer exists."));

    const mission =
      scope?.type === "project" && scope.missionId !== null
        ? (snapshot?.missions.find(
            (item) => item.id === scope.missionId && item.projectId === scope.projectId,
          ) ?? null)
        : null;

    const cwds =
      scope?.type === "all-projects"
        ? (snapshot?.projects ?? []).flatMap((item) => missionSkillDirectories(item, null))
        : missionSkillDirectories(project ?? null, mission);

    const skills = yield* attempt(async () =>
      skillSummaries(await availableSkills(store, skillLocation(dataDir), cwds)),
    );

    send({ id, type: "skills", skills });

    return sent;
  });
