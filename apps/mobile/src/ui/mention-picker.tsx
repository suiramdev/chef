import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import {
  agentMention,
  connectorMention,
  foundForgeItem,
  type MentionData,
  missionMention,
  sentMention,
  skillMention,
} from "@chef/client-runtime/mentions";
import { botAvailableIn, type Mission } from "@chef/domain";
import { useDeferredValue } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import type { EnvironmentView } from "../model/environments";
import type { MentionQuery } from "../model/prompt";
import { useRemote } from "../model/remote";
import { liveBots } from "../model/use-environments";
import { BotAvatar } from "./avatar";
import { Icon } from "./icon";
import { PlainRows, Row } from "./list";
import { Txt } from "./text";

const keepsEditorFocus =
  Platform.OS === "web"
    ? { onMouseDown: (event: { preventDefault: () => void }) => event.preventDefault() }
    : {};

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");
const nameOf = (path: string) => path.split("/").at(-1) ?? path;

export function MentionPicker({
  environment,
  projectId,
  mission,
  query,
  onPick,
}: {
  readonly environment: EnvironmentView;
  readonly projectId: string | null;
  readonly mission: Mission | null;
  readonly query: MentionQuery;
  readonly onPick: (mention: MentionData) => void;
}) {
  const styles = useStyles();
  const { snapshot, key } = environment;
  const text = useDeferredValue(query.query);
  const repositories = snapshot?.projects.flatMap((project) => project.repositories) ?? [];
  const needle = text.toLowerCase();
  const { trigger } = query;
  const has = (value: string) => value.toLowerCase().includes(needle);

  const files = useRemote(
    key,
    trigger === "@" && projectId
      ? { type: "search-files", projectId, missionId: mission?.id ?? null, query: text }
      : null,
    "files",
  );

  const items = useRemote(
    key,
    trigger === "!" || trigger === "#"
      ? {
          type: "search-forge-items",
          projectId,
          query: text,
          kind: trigger === "#" ? "issue" : undefined,
        }
      : null,
    "forge-items",
    { timeoutMs: 30_000 },
  );

  const skills = useRemote(
    key,
    trigger === "/"
      ? {
          type: "list-skills",
          scope: projectId
            ? { type: "project", projectId, missionId: mission?.id ?? null }
            : { type: "all-projects" },
        }
      : null,
    "skills",
  );

  const loading = files.loading || items.loading || skills.loading;

  const connectors = (snapshot?.mcpServers ?? [])
    .filter((server) => server.enabled && server.exposure !== "hidden" && has(server.name))
    .map((server) => (
      <Row
        key={server.name}
        icon="connector"
        title={server.name}
        detail={server.description}
        detailLines={1}
        onPress={() => onPick(connectorMention(server))}
      />
    ));

  const found = (items.value?.forgeItems.items ?? [])
    .filter((item) => trigger !== "#" || item.kind === "issue")
    .slice(0, 30)
    .map((item) => (
      <Row
        key={`${item.hostname}/${item.repository}/${item.kind}/${item.number}`}
        icon={item.kind === "issue" ? "issue" : "pull-request"}
        title={item.title}
        detail={`${item.repository} ${forgeItemReference(item)}`}
        detailLines={1}
        onPress={() => onPick(foundForgeItem(item))}
      />
    ));

  const missions = (snapshot?.missions ?? [])
    .filter((other) => other.archivedAt === null && other.id !== mission?.id)
    .filter((other) => has(other.name))
    .slice(0, 30)
    .map((other) => (
      <Row
        key={other.id}
        icon="chat"
        title={other.name}
        onPress={() => onPick(missionMention(other))}
      />
    ));

  const people = [
    ...liveBots(snapshot)
      .filter((bot) => botAvailableIn(bot, projectId) && has(bot.name))
      .map((bot) => (
        <Row
          key={bot.id}
          media={<BotAvatar bot={bot} size={26} />}
          title={bot.name}
          detail={bot.title}
          onPress={() => onPick(agentMention(bot))}
        />
      )),
    ...(files.value?.files ?? []).map((file) => (
      <Row
        key={`${file.repositoryId}/${file.path}`}
        icon={file.kind === "folder" ? "folder-open" : "file"}
        title={nameOf(file.path)}
        detail={folderOf(file.path) || null}
        detailLines={1}
        onPress={() =>
          onPick(
            sentMention(
              { type: file.kind, repositoryId: file.repositoryId, path: file.path },
              `@${nameOf(file.path)}`,
              repositories,
            ),
          )
        }
      />
    )),
  ];

  const known = (skills.value?.skills ?? [])
    .filter((skill) => has(skill.name))
    .slice(0, 40)
    .map((skill) => (
      <Row
        key={skill.name}
        icon="ai"
        title={skill.name}
        detail={skill.description}
        detailLines={1}
        onPress={() => onPick(skillMention(skill))}
      />
    ));

  const rows = {
    "@": people,
    "!": found,
    "#": [...found, ...missions],
    "/": [...known, ...connectors],
  }[trigger];

  const problem = files.error ?? items.error ?? skills.error;

  return (
    <View style={styles.panel} {...keepsEditorFocus}>
      <ScrollView keyboardShouldPersistTaps="always">
        {rows.length > 0 ? (
          <PlainRows>{rows}</PlainRows>
        ) : (
          <View style={styles.empty}>
            <Icon icon="search" size={18} tone="mutedForeground" />
            <Txt variant="small" tone="mutedForeground">
              {loading ? "Searching…" : (problem ?? "Nothing matches. Keep typing.")}
            </Txt>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    panel: {
      maxHeight: 264,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    empty: { flexDirection: "row", alignItems: "center", gap: 8, padding: 16 },
  }),
);
