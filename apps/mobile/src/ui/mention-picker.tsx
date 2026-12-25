import { forgeItemReference, forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import { botAvailableIn, type Mission, type PromptMention } from "@chef/domain";
import { useDeferredValue } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import type { EnvironmentView } from "../model/environments";
import type { MentionQuery } from "../model/prompt";
import { useRemote } from "../model/remote";
import { liveBots } from "../model/use-environments";
import { BotAvatar } from "./avatar";
import { Icon } from "./icon";
import { PlainRows, Row } from "./list";
import { Txt } from "./text";

export type Mentioned = { readonly label: string; readonly target: PromptMention["target"] };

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
  readonly onPick: (mentioned: Mentioned) => void;
}) {
  const styles = useStyles();
  const { snapshot, key } = environment;
  const text = useDeferredValue(query.query);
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
        icon="tool"
        title={server.name}
        detail={server.description}
        detailLines={1}
        onPress={() =>
          onPick({
            label: `@${server.name}`,
            target: { type: "connector", name: server.name },
          })
        }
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
        onPress={() =>
          onPick({
            label: `${forgeItemReference(item)} ${item.title}`,
            target: {
              type: "forge-item",
              ...forgeItemTarget(item),
              title: item.title.slice(0, 1024),
              state: item.state,
              draft: item.draft,
            },
          })
        }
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
        onPress={() =>
          onPick({
            label: `#${other.name}`,
            target: { type: "mission", missionId: other.id },
          })
        }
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
          onPress={() => onPick({ label: `@${bot.name}`, target: { type: "bot", botId: bot.id } })}
        />
      )),
    ...(files.value?.files ?? []).map((file) => (
      <Row
        key={`${file.repositoryId}/${file.path}`}
        icon={file.kind === "folder" ? "folder-open" : "file-code"}
        title={nameOf(file.path)}
        detail={folderOf(file.path) || null}
        detailLines={1}
        onPress={() =>
          onPick({
            label: `@${file.path}`,
            target: { type: file.kind, repositoryId: file.repositoryId, path: file.path },
          })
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
        icon="skill"
        title={skill.name}
        detail={skill.description}
        detailLines={1}
        onPress={() =>
          onPick({
            label: `/${skill.name}`,
            target: { type: "skill", name: skill.name },
          })
        }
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
    <View style={styles.panel}>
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
