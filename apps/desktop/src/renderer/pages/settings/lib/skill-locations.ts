import {
  type AgentAccount,
  type InstalledSkill,
  type Project,
  type SkillCatalog,
  SkillName,
  SkillsSource,
  type SkillTarget,
} from "@chef/domain";
import type { SkillCommand } from "@chef/protocol";
import { Schema } from "effect";

export const isSkillName = Schema.is(SkillName);

export const isSkillsSource = Schema.is(SkillsSource);

export type ChangeSkills = (
  command: Exclude<SkillCommand, { type: "skill-catalog" | "read-skill" }>,
) => Promise<SkillCatalog>;

export interface SkillLocationOption {
  key: string;
  label: string;
  target: SkillTarget;
  directory: string;
  projectName: string | null;
  repositoryName: string | null;
  skills: ReadonlyArray<InstalledSkill>;
}

export function skillLocationOptions(
  catalog: SkillCatalog,
  projects: ReadonlyArray<Project>,
  account: AgentAccount,
): SkillLocationOption[] {
  const repositories = catalog.repositories.flatMap((entry) => {
    const project = projects.find((item) => item.id === entry.projectId);
    const repository = project?.repositories.find((item) => item.id === entry.repositoryId);

    if (!project || !repository) return [];

    return [
      {
        key: `${project.id}:${repository.id}`,
        label:
          project.repositories.length > 1 ? `${project.name} / ${repository.name}` : project.name,
        target: {
          type: "repository" as const,
          projectId: project.id,
          repositoryId: repository.id,
        },
        directory: entry.directory,
        projectName: project.name,
        repositoryName: repository.name,
        skills: entry.skills,
      },
    ];
  });

  return [
    {
      key: "user",
      label: `User · ${account.name}`,
      target: { type: "user" },
      directory: catalog.user.directory,
      projectName: null,
      repositoryName: null,
      skills: catalog.user.skills,
    },
    ...repositories,
  ];
}
