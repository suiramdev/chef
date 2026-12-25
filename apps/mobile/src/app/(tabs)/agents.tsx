import { type Bot, isThreadUnread, missionActivityStatuses } from "@chef/domain";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";

import { themed, useColors } from "../../lib/theme";
import { environments, type EnvironmentView } from "../../model/environments";
import {
  allows,
  environmentParam,
  liveBots,
  useEnvironments,
  useSettingsServer,
} from "../../model/use-environments";
import { BotAvatar } from "../../ui/avatar";
import { Button, IconButton, Spinner } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { PlainRows, Row, SectionHeader } from "../../ui/list";
import { LargeTitle, Screen } from "../../ui/screen";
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
  const styles = useStyles();
  const colors = useColors();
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
    <Screen
      tabs
      onRefresh={() => void environments.refreshAll()}
      header={
        <LargeTitle
          title="Agents"
          actions={
            allows(target, "admin") ? (
              <IconButton icon="add" label="Add an agent" onPress={add} />
            ) : null
          }
        />
      }
    >
      {servers.length === 0 ? (
        <Empty
          icon="chef-hat"
          title="No agents yet"
          detail="An agent is a teammate with one job. Mention it with @ in a mission."
        />
      ) : null}
      {servers.map(({ environment, bots }) => (
        <View key={environment.key}>
          {all.length > 1 ? <SectionHeader title={environment.label} count={bots.length} /> : null}
          <PlainRows>
            {bots.map((bot) => {
              const state = agentState(environment, bot);

              return (
                <Row
                  key={bot.id}
                  media={<BotAvatar bot={bot} size={44} />}
                  title={bot.name}
                  detail={state.text}
                  detailLines={2}
                  tone={environment.state === "connected" ? "default" : "dim"}
                  control={
                    state.kind === "working" ? (
                      <Spinner size={15} />
                    ) : state.kind === "idle" ? undefined : (
                      <View
                        style={[
                          styles.dot,
                          {
                            backgroundColor:
                              state.kind === "waiting" ? colors.warning : colors.accent,
                          },
                        ]}
                      />
                    )
                  }
                  trail="forward"
                  onPress={() =>
                    router.push({
                      pathname: "/env/[environmentId]/agent/[botId]",
                      params: { environmentId: environmentParam(environment), botId: bot.id },
                    })
                  }
                />
              );
            })}
          </PlainRows>
        </View>
      ))}
      <View style={styles.banner}>
        <Banner
          title="Need another specialist?"
          detail="The Marketplace has agents ready to install."
          icon="store"
          action={
            <Button
              label="Browse"
              size="sm"
              tone="secondary"
              onPress={() => router.push("/marketplace")}
            />
          }
        />
      </View>
    </Screen>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    dot: { width: 9, height: 9, borderRadius: 5 },
    banner: { paddingHorizontal: 16, paddingTop: 18 },
  }),
);
