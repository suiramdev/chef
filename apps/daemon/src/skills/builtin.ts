import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Skill } from "@chef/domain";

export const manageAgentsSkillName = "manage-agents";

export interface BuiltinSkill extends Skill {
  readonly content: string;
}

const manageAgents: BuiltinSkill = {
  name: manageAgentsSkillName,
  description:
    "Create, edit or delete Chef agents (the bots users mention in chats, with their own instructions, model, skills and MCP servers). Use when the user asks to add, change, rename, configure or remove an agent, or to see which agents exist.",
  content: `# Manage Chef agents

Chef agents are the bots the user mentions in a mission chat (\`@Reviewer\`). Each has a name, a title, a description, its own instructions, a model, an effort, an approval mode, where it is available, which skills it loads and which MCP servers it reaches. Pi is Chef's default agent: it is not one of these agents and can't be changed here.

## Tools

- \`list_agents\`: the active agents with all their settings. Call it before changing anything, so you work from the current names and values.
- \`create_agent\`: adds an agent. Only \`name\` and \`title\` are required; everything else has a sensible default (Pi's default model, every skill, no MCP server, available everywhere, auto approvals).
- \`update_agent\`: changes the agent named \`agent\` (its current name, any case). Pass only the fields to change; \`name\` renames it.
- \`delete_agent\`: deletes the agent named \`agent\`. Its past messages stay in their chats.

Each change asks the user for approval unless their approval mode allows it, and Settings shows the result at once.

## How to work

- Do only what the user asked. Never delete, rename or change an agent the user didn't ask about.
- Before deleting, confirm with \`ask_user_question\` which agent goes, unless the user just named it explicitly and asked to delete it.
- When the request is vague (what the agent is for, how strict it is), ask one short question with \`ask_user_question\` instead of guessing.
- Pick a short, unique name (one word is best, like \`Reviewer\`), different from every existing agent and from Pi. The title says the role in a few words; the description says in one sentence when to call on the agent.
- Write focused instructions: the agent's role, how it works and what it must not do, in a few short paragraphs. Don't repeat Chef's general rules or invent project facts.
- Leave \`model\` and \`effort\` null unless the user asks for a specific model or effort. Restrict \`skills\` or \`mcpServers\` only when the user asks.
- Use \`ask\` approvals for agents that should always check with the user before acting, \`auto\` otherwise.
- When done, tell the user in one or two sentences what changed.
`,
};

export const builtinSkills: ReadonlyArray<BuiltinSkill> = [manageAgents];

export const isBuiltinSkill = (name: string) => builtinSkills.some((skill) => skill.name === name);

// SAFETY: a JSON string is a valid YAML double-quoted scalar, so the description survives any punctuation.
const skillFile = (skill: BuiltinSkill) =>
  `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n${skill.content.trim()}\n`;

async function writeBuiltinSkills(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });

  for (const entry of await readdir(directory))
    if (!isBuiltinSkill(entry)) await rm(join(directory, entry), { recursive: true, force: true });

  for (const skill of builtinSkills) {
    const folder = join(directory, skill.name);
    const path = join(folder, "SKILL.md");
    const text = skillFile(skill);

    await mkdir(folder, { recursive: true });

    if ((await readFile(path, "utf8").catch(() => null)) === text) continue;

    const temporary = `${path}.${process.pid}.tmp`;

    await writeFile(temporary, text);
    await rename(temporary, path);
  }
}

const installs = new Map<string, Promise<void>>();

// SAFETY: built-in skills are real files so Pi loads them like any other skill. Chef owns their directory, outside the user's skills and the skills CLI's folder; it rewrites it from this code once per daemon, so an upgrade replaces stale content and a retired built-in disappears.
export function installBuiltinSkills(directory: string): Promise<void> {
  let install = installs.get(directory);

  if (!install) {
    install = writeBuiltinSkills(directory).catch((cause: unknown) => {
      installs.delete(directory);

      throw cause;
    });

    installs.set(directory, install);
  }

  return install;
}
