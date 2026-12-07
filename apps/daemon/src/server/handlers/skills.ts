import { Effect, Exit, Match } from "effect";

import { attempt } from "../../shared/errors";
import { skillCatalog, skillDirectories, skillLocation } from "../../skills/catalog";
import { installSkills, removeSkill, updateSkills } from "../../skills/cli";
import { createSkill, deleteSkill, readSkillDocument, updateSkill } from "../../skills/documents";
import { listSkills } from "../../skills/locate";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "skill-catalog",
  "read-skill",
  "create-skill",
  "update-skill",
  "delete-skill",
  "install-skill",
  "update-skills",
  "remove-skill",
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
  { dataDir, piExtensions, refreshSessions, shutdown },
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
      command.type === "update-skills" ||
      command.type === "remove-skill"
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

      if (command.type !== "skill-catalog")
        yield* attempt(() =>
          Match.value(command).pipe(
            Match.when({ type: "create-skill" }, (input) => createSkill(location, input)),
            Match.when({ type: "update-skill" }, (input) => updateSkill(location, input)),
            Match.when({ type: "delete-skill" }, ({ name }) => deleteSkill(location, name)),
            Match.when({ type: "install-skill" }, ({ source }) =>
              installSkills(location, source, signal),
            ),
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

      const catalog = yield* attempt(() => skillCatalog(location));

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
          Match.when({ type: "remove-pi-package" }, ({ source }) => piExtensions.remove(source)),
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

    const skills = yield* attempt(async () =>
      listSkills(await skillDirectories(skillLocation(dataDir))),
    );

    send({ id, type: "skills", skills });

    return sent;
  });
