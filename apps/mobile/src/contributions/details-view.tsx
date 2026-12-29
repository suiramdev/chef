import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { Colors } from "../lib/theme";
import { Icon, type IconName } from "../ui/icon";
import { Group, Row, SectionHeader } from "../ui/list";
import { Labels } from "./parts";

export function ChoiceRowView({
  title,
  value,
  onOpen,
}: {
  readonly title: string;
  readonly value?: string;
  readonly onOpen?: () => void;
}) {
  return (
    <Row
      title={title}
      value={value || "None"}
      trail={onOpen ? "forward" : undefined}
      onPress={onOpen}
    />
  );
}

export function ChoiceRowsView({
  sheets,
  children,
}: {
  readonly sheets?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <>
      <Group>{children}</Group>
      {sheets}
    </>
  );
}

export function LinkedRowView({
  icon,
  tone,
  title,
  repository,
  number,
  onOpen,
}: {
  readonly icon: IconName;
  readonly tone: keyof Colors;
  readonly title: string;
  readonly repository: string;
  readonly number: number;
  readonly onOpen: () => void;
}) {
  return (
    <Row
      media={<Icon icon={icon} size={19} tone={tone} />}
      title={title}
      detail={`${repository} #${number}`}
      trail="forward"
      onPress={onOpen}
    />
  );
}

export function DetailsView({
  labels,
  missions,
  linked,
  children,
}: {
  readonly labels?: ReactNode;
  readonly missions?: ReactNode;
  readonly linked?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <View>
      {labels ? (
        <View style={styles.labels}>
          <Labels>{labels}</Labels>
        </View>
      ) : null}
      {children}
      {missions ? (
        <>
          <SectionHeader title="Missions" />
          <Group>{missions}</Group>
        </>
      ) : null}
      {linked ? (
        <>
          <SectionHeader title="Linked" />
          <Group>{linked}</Group>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ labels: { paddingHorizontal: 16, paddingBottom: 12 } });
