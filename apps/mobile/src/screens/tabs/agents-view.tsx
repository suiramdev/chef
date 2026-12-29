import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../../lib/theme";
import { Button, IconButton, Speck } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { PlainRows, Row, SectionHeader } from "../../ui/list";
import { LargeTitle, Screen } from "../../ui/screen";

const specks = { waiting: "attention", working: "busy", unread: "unread" } as const;

export function AgentsView({
  empty,
  onRefresh,
  onAdd,
  onBrowse,
  children,
}: {
  readonly empty: boolean;
  readonly onRefresh: () => void;
  readonly onAdd?: () => void;
  readonly onBrowse: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Screen
      tabs
      onRefresh={onRefresh}
      header={
        <LargeTitle
          title="Agents"
          actions={onAdd ? <IconButton icon="add" label="Add an agent" onPress={onAdd} /> : null}
        />
      }
    >
      {empty ? (
        <Empty
          icon="chef-hat"
          title="No agents yet"
          detail="An agent is a teammate with one job. Mention it with @ in a mission."
        />
      ) : null}
      {children}
      <View style={styles.banner}>
        <Banner
          title="Need another specialist?"
          detail="The Marketplace has agents ready to install."
          icon="store"
          action={<Button label="Browse" size="sm" tone="secondary" onPress={onBrowse} />}
        />
      </View>
    </Screen>
  );
}

export function AgentServerView({
  title,
  count,
  children,
}: {
  readonly title: string | null;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <View>
      {title === null ? null : <SectionHeader title={title} count={count} />}
      <PlainRows>{children}</PlainRows>
    </View>
  );
}

export function AgentRowView({
  name,
  avatar,
  state,
  text,
  connected,
  onPress,
}: {
  readonly name: string;
  readonly avatar: ReactNode;
  readonly state: "waiting" | "working" | "unread" | "idle";
  readonly text: string;
  readonly connected: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Row
      media={avatar}
      title={name}
      detail={text}
      detailLines={2}
      tone={connected ? "default" : "dim"}
      control={state === "idle" ? undefined : <Speck state={specks[state]} />}
      trail="forward"
      onPress={onPress}
    />
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    banner: { paddingHorizontal: 16, paddingTop: 18 },
  }),
);
