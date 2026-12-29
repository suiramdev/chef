import { plural } from "@chef/client-runtime/plural";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Empty } from "../../../ui/feedback";
import { Group, Row, SectionHeader } from "../../../ui/list";

export function ProjectsView({
  empty,
  children,
  archived,
  archivedCount = 0,
}: {
  readonly empty: boolean;
  readonly children?: ReactNode;
  readonly archived?: ReactNode;
  readonly archivedCount?: number;
}) {
  return (
    <>
      {empty ? (
        <Empty
          icon="folder-open"
          title="No projects yet"
          detail="A project groups the repositories behind one product."
        />
      ) : (
        <>
          <View style={styles.gap} />
          <Group>{children}</Group>
        </>
      )}
      {archivedCount > 0 ? (
        <>
          <SectionHeader title="Archived" count={archivedCount} />
          <Group>{archived}</Group>
        </>
      ) : null}
    </>
  );
}

export function ProjectRowView({
  name,
  icon,
  repositories,
  missions,
  onPress,
}: {
  readonly name: string;
  readonly icon: ReactNode;
  readonly repositories: string;
  readonly missions: number;
  readonly onPress: () => void;
}) {
  return (
    <Row
      media={icon}
      title={name}
      detail={[repositories || "No repositories", plural(missions, "mission")].join(" · ")}
      trail="forward"
      onPress={onPress}
    />
  );
}

const styles = StyleSheet.create({ gap: { height: 6 } });
