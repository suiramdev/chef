import { type SkillCatalog, SkillName, SkillsSource } from "@chef/domain";
import type { SkillCommand } from "@chef/protocol";
import { Schema } from "effect";

export const isSkillName = Schema.is(SkillName);

export const isSkillsSource = Schema.is(SkillsSource);

export type ChangeSkills = (
  command: Exclude<SkillCommand, { type: "skill-catalog" | "read-skill" }>,
) => Promise<SkillCatalog>;
