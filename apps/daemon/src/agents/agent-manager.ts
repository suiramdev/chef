import { type Bot, defaultAgentName } from "@chef/domain";

import { BotError, type Bots } from "./bots";
import { type AgentManager, type AgentSettings, type AgentToolReply, refuse } from "./request";

const settingsOf = (bot: Bot): AgentSettings => ({
  name: bot.name,
  title: bot.title,
  description: bot.description,
  instructions: bot.instructions,
  model: bot.model,
  effort: bot.effort,
  approvalMode: bot.approvalMode,
  availability: bot.availability,
  skills: bot.skills,
  mcpServers: bot.mcpServers,
});

export const sameName = (left: string, right: string) =>
  left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();

const reservedName = (name: string | undefined) =>
  name !== undefined && sameName(name, defaultAgentName)
    ? refuse(`${defaultAgentName} is Chef's default agent. Pick another name.`)
    : undefined;

export function botManager(
  bots: Pick<Bots, "list" | "create" | "update" | "setArchived">,
  changed: () => Promise<void>,
): AgentManager {
  const saving = async (work: () => Promise<string>): Promise<AgentToolReply> => {
    try {
      const text = await work();
      await changed();

      return { text, isError: false };
    } catch (cause) {
      if (cause instanceof BotError) return refuse(cause.message);

      throw cause;
    }
  };

  const withAgent = async (
    name: string,
    use: (bot: Bot) => Promise<AgentToolReply>,
  ): Promise<AgentToolReply> => {
    if (sameName(name, defaultAgentName))
      return refuse(`${defaultAgentName} is Chef's default agent and can't be changed here.`);

    const active = await bots.list();
    const bot = active.find((item) => sameName(item.name, name));

    if (!bot)
      return refuse(
        active.length
          ? `There is no agent named ${name}. The agents are: ${active.map((item) => item.name).join(", ")}.`
          : `There is no agent named ${name}; Chef has no agents yet.`,
      );

    return use(bot);
  };

  return {
    list: async () => {
      const active = await bots.list();

      return {
        text: active.length ? JSON.stringify(active.map(settingsOf)) : "Chef has no agents yet.",
        isError: false,
      };
    },
    create: async (settings) =>
      reservedName(settings.name) ??
      saving(async () => {
        const bot = await bots.create({
          description: "",
          instructions: "",
          approvalMode: "auto",
          availability: { type: "everywhere" },
          ...settings,
          name: settings.name.trim(),
          harnessId: "chef",
        });

        return `Created ${bot.name}: ${JSON.stringify(settingsOf(bot))}`;
      }),
    update: (agent, patch, caller) =>
      withAgent(agent, async (bot) => {
        const fields = Object.keys(patch);

        if (fields.length === 0) return refuse("Pass at least one setting to change.");

        if (
          caller === bot.id &&
          patch.instructions !== undefined &&
          patch.instructions !== bot.instructions
        )
          return refuse(
            "You can't rewrite your own instructions: the user wrote them. Add a standing rule with add_rule in your chat, propose one with propose_rule in a mission, or ask the user to edit your instructions in Settings.",
          );

        return (
          reservedName(patch.name) ??
          saving(async () => {
            await bots.update(
              bot.id,
              patch.name === undefined ? patch : { ...patch, name: patch.name.trim() },
            );

            return `Updated ${bot.name}: ${fields.join(", ")}.`;
          })
        );
      }),
    remove: (agent) =>
      withAgent(agent, (bot) =>
        saving(async () => {
          await bots.setArchived(bot.id, true);

          return `Deleted ${bot.name}.`;
        }),
      ),
  };
}
