import type { Database } from "@chef/database";
import { mentionedRepositoryId, type Mission, type Project } from "@chef/domain";
import type { PromptContext } from "@chef/protocol";

import { skillLocation } from "../skills/catalog";
import { availableSkills, missionSkillDirectories } from "../skills/context";
import type { LocatedSkill } from "../skills/locate";
import { ThreadError } from "./errors";

export async function validatePrompt(
  database: Pick<Database, "snapshot" | "skillStates" | "mcpServers">,
  dataDirectory: string,
  mission: Mission | null,
  project: Project | null,
  prompt: string,
  requested: PromptContext,
): Promise<LocatedSkill[]> {
  if (!prompt.trim()) throw new ThreadError("Enter a prompt to start the conversation.", "prompt");

  const { mentions, attachmentIds } = requested;

  if (mission === null && mentions.some(({ target }) => mentionedRepositoryId(target) !== null))
    throw new ThreadError(
      "An agent chat has no Repositories: mention Projects, Missions, agents, skills, connectors, issues, pull requests and attached files only.",
      "context",
    );

  const projectRepositoryIds = new Set(
    (project?.repositories ?? []).map((repository) => repository.id),
  );

  let previousEnd = 0;

  for (const { start, end, target } of mentions) {
    if (start < previousEnd || end <= start || end > prompt.length)
      throw new ThreadError(
        "Place each mention inside the prompt without overlapping another.",
        "context",
      );

    previousEnd = end;
    const repositoryId = mentionedRepositoryId(target);

    if (repositoryId !== null && !projectRepositoryIds.has(repositoryId))
      throw new ThreadError(
        "Mention Repositories, folders and files belonging to this Project.",
        "context",
      );

    if (
      (target.type === "file" || target.type === "folder") &&
      target.path
        .split("/")
        .some((segment) => ["", ".", ".."].includes(segment) || segment.includes("\0"))
    )
      throw new ThreadError(
        "Mention folders and files by their path inside a Repository.",
        "context",
      );
  }

  const projectIds = new Set(
    mentions.flatMap(({ target }) => (target.type === "project" ? [target.projectId] : [])),
  );

  if (projectIds.size > 0) {
    const { projects } = await database.snapshot();

    for (const projectId of projectIds)
      if (!projects.some((item) => item.id === projectId))
        throw new ThreadError("A mentioned Project no longer exists.", "context");
  }

  const missionIds = new Set(
    mentions.flatMap(({ target }) => (target.type === "mission" ? [target.missionId] : [])),
  );

  if (missionIds.size > 0) {
    const { missions } = await database.snapshot();

    for (const missionId of missionIds)
      if (
        mission === null
          ? !missions.some((item) => item.id === missionId)
          : missionId === mission.id ||
            !missions.some(
              (item) => item.id === missionId && item.projectId === (project?.id ?? null),
            )
      )
        throw new ThreadError(
          mission === null
            ? "A mentioned Mission no longer exists."
            : project
              ? "Mention other Missions that still belong to this Project."
              : "Mention other Missions that aren't in a Project either.",
          "context",
        );
  }

  if (new Set(attachmentIds).size !== attachmentIds.length)
    throw new ThreadError("Attach each file once.", "attachment");

  if (
    mentions.some(
      ({ target }) => target.type === "attachment" && !attachmentIds.includes(target.attachmentId),
    )
  )
    throw new ThreadError("Mention only files attached to this message.", "attachment");

  const connectorNames = new Set(
    mentions.flatMap(({ target }) => (target.type === "connector" ? [target.name] : [])),
  );

  if (connectorNames.size > 0) {
    const servers = await database.mcpServers();

    for (const name of connectorNames)
      if (
        !servers.some(
          ({ settings }) =>
            settings.name === name && settings.enabled && settings.exposure !== "hidden",
        )
      )
        throw new ThreadError(`The connector "${name}" is no longer available.`, "context");
  }

  const skillNames = [
    ...new Set(mentions.flatMap(({ target }) => (target.type === "skill" ? [target.name] : []))),
  ];

  const available = new Map(
    skillNames.length > 0
      ? (
          await availableSkills(
            database,
            skillLocation(dataDirectory),
            missionSkillDirectories(project, mission),
          )
        ).map((skill) => [skill.name, skill] as const)
      : [],
  );

  const located: LocatedSkill[] = [];

  for (const name of skillNames) {
    const skill = available.get(name);

    if (!skill) throw new ThreadError(`The skill "${name}" is no longer available.`, "context");

    located.push(skill);
  }

  return located;
}
