import { type Bot, isThreadUnread, missionActivityStatuses } from "@chef/domain";
import { router } from "expo-router";

import { environments, type EnvironmentView } from "../../model/environments";
import {
  allows,
  environmentParam,
  liveBots,
  useEnvironments,
  useSettingsServer,
} from "../../model/use-environments";
import { AgentRowView, AgentServerView, AgentsView } from "../../screens/tabs/agents-view";
import { BotAvatar } from "../../ui/avatar";
import { Welcome } from "../../ui/welcome";

type State = { readonly kind: "waiting" | "working" | "unread" | "idle"; readonly text: string };

export function agentState({ snapshot }: EnvironmentView, bot: Bot): State {
  if (!snapshot) return { kind: "idle", text: bot.title };
  const statuses = missionActivityStatuses(snapshot.activity);
  const owned = snapshot.missions.filter((mission) => mission.ownerBotId === bot.id);
  const waiting = owned.find((mission) => statuses.get(mission.id) === "awaiting-approval");
  const chat = snapshot.chatActivity.find((entry) => entry.botId === bot.id);
  const working = owned.filter((mission) => statuses.has(mission.id));
  const [first] = working;

  if (chat?.status === "awaiting-approval") return { kind: "waiting", text: "Waiting for you" };
  if (waiting) return { kind: "waiting", text: `Waiting for you in ${waiting.name}` };
  if (chat) return { kind: "working", text: "Writing to you" };
  if (first)
    return {
      kind: "working",
      text: `Working in ${first.name}${working.length > 1 ? ` and ${working.length - 1} more` : ""}`,
    };

  const thread = snapshot.threads.find(
    (entry) => entry.botId === bot.id && entry.missionId === null,
  );

  return thread && isThreadUnread(thread)
    ? { kind: "unread", text: "Unread reply" }
    : { kind: "idle", text: bot.title };
}

export default function AgentsScreen() {
  const all = useEnvironments();
  const target = useSettingsServer();

  if (all.length === 0) return <Welcome />;

  const servers = all
    .map((environment) => ({ environment, bots: liveBots(environment.snapshot) }))
    .filter(({ bots }) => bots.length > 0);

  const add = () =>
    target &&
    router.push({
      pathname: "/env/[environmentId]/agent/[botId]/edit",
      params: { environmentId: environmentParam(target), botId: "new" },
    });

  return (
    <AgentsView
      empty={servers.length === 0}
      onRefresh={() => void environments.refreshAll()}
      onAdd={allows(target, "admin") ? add : undefined}
      onBrowse={() => router.push("/marketplace")}
    >
      {servers.map(({ environment, bots }) => (
        <AgentServerView
          key={environment.key}
          title={all.length > 1 ? environment.label : null}
          count={bots.length}
        >
          {bots.map((bot) => {
            const state = agentState(environment, bot);

            return (
              <AgentRowView
                key={bot.id}
                avatar={<BotAvatar bot={bot} size={44} />}
                name={bot.name}
                state={state.kind}
                text={state.text}
                connected={environment.state === "connected"}
                onPress={() =>
                  router.push({
                    pathname: "/env/[environmentId]/agent/[botId]",
                    params: { environmentId: environmentParam(environment), botId: bot.id },
                  })
                }
              />
            );
          })}
        </AgentServerView>
      ))}
    </AgentsView>
  );
}
