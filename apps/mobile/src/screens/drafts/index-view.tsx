import type { ReactNode } from "react";
import { View } from "react-native";

import { IconButton } from "../../ui/controls";
import { Empty } from "../../ui/feedback";
import { SearchField } from "../../ui/field";
import { PlainRows, Row, SectionHeader } from "../../ui/list";
import { NavBar, Screen } from "../../ui/screen";

export function DraftsView({
  onNew,
  searchable,
  query,
  onQuery,
  empty,
  children,
  sheet,
}: {
  readonly onNew?: () => void;
  readonly searchable: boolean;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly empty: boolean;
  readonly children?: ReactNode;
  readonly sheet?: ReactNode;
}) {
  const searching = query.trim() !== "";

  return (
    <Screen
      header={
        <NavBar
          title="Drafts"
          actions={onNew ? <IconButton icon="add" label="New draft" onPress={onNew} /> : null}
        />
      }
    >
      {searchable ? (
        <SearchField value={query} onChangeText={onQuery} placeholder="Search drafts" />
      ) : null}
      {empty ? (
        <Empty
          icon="note"
          title={searching ? "No drafts match" : "No drafts yet"}
          detail={searching ? undefined : "Write a mission down now and start it later."}
        />
      ) : (
        children
      )}
      {sheet}
    </Screen>
  );
}

export function DraftGroupView({
  project,
  server,
  count,
  children,
}: {
  readonly project: string;
  readonly server?: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <View>
      <SectionHeader title={server ? `${project} on ${server}` : project} count={count} />
      <PlainRows>{children}</PlainRows>
    </View>
  );
}

export function DraftRowView({
  title,
  body,
  started,
  updated,
  onPress,
}: {
  readonly title: string;
  readonly body: string;
  readonly started: boolean;
  readonly updated: string;
  readonly onPress: () => void;
}) {
  return (
    <Row
      icon={started ? "message-done" : "note"}
      title={title}
      detail={body.replace(/\s+/g, " ").trim() || "Empty"}
      detailLines={1}
      value={updated}
      onPress={onPress}
    />
  );
}
