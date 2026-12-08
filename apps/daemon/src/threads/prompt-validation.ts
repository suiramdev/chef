import type { Database } from "@chef/database";
import {
  botAvailableIn,
  addressedAgents,
  mentionedRepositoryId,
  type Mission,
  type Project,
} from "@chef/domain";
import type { PromptContext } from "@chef/protocol";

import { skillDirectories, skillLocation } from "../skills/catalog";
import { locateSkills, type LocatedSkill } from "../skills/locate";
import { ThreadError } from "./errors";

export async function validatePrompt(
  database: Pick<Database, "snapshot" | "bots">,
  dataDirectory: string,
  mission: Mission,
  project: Project | null,
  prompt: string,
  requested: PromptContext,
): Promise<LocatedSkill[]> {
  if (!prompt.trim()) throw new ThreadError("Enter a prompt to start the conversation.", "prompt");

  const { mentions, attachmentIds } = requested;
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

  const missionIds = new Set(
    mentions.flatMap(({ target }) => (target.type === "mission" ? [target.missionId] : [])),
  );

  const botIds = addressedAgents(requested).botIds;

  if (botIds.length > 0) {
    const bots = await database.bots();

    for (const botId of botIds) {
      const bot = bots.find((item) => item.id === botId);

      if (!bot || bot.archivedAt !== null)
        throw new ThreadError(
          "An agent this message is for was deleted. Choose another and try again.",
          "context",
        );

      if (!botAvailableIn(bot, project?.id ?? null))
        throw new ThreadError(`${bot.name} isn't available in this project.`, "context");
    }
  }

  if (missionIds.size > 0) {
    const { missions } = await database.snapshot();

    for (const missionId of missionIds)
      if (
        missionId === mission.id ||
        !missions.some((item) => item.id === missionId && item.projectId === (project?.id ?? null))
      )
        throw new ThreadError(
          project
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

  const skillNames = [
    ...new Set(mentions.flatMap(({ target }) => (target.type === "skill" ? [target.name] : []))),
  ];

  const available = new Map(
    skillNames.length > 0
      ? (await locateSkills(await skillDirectories(skillLocation(dataDirectory)))).map(
          (skill) => [skill.name, skill] as const,
        )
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
