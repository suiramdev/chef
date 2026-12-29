import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, IconButton, Segmented } from "../../../../../ui/controls";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { Txt } from "../../../../../ui/text";

export type ProfilePart = "missions" | "activity" | "details";

export function MissingProfileView() {
  return (
    <Screen header={<NavBar title="Agent" />}>
      <Empty icon="chef-hat" title="Agent not found" />
    </Screen>
  );
}

export function NoAgentMissionsView({ name }: { readonly name: string }) {
  return <Empty icon="chat" title="No missions yet" detail={`Hand one to ${name}.`} />;
}

export function AgentMissionsView({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <>
      <SectionHeader title={title} count={count} />
      {children}
    </>
  );
}

export function ActivityStatusView({
  error,
  onRetry,
}: {
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  return error ? (
    <Problem message={error} onRetry={onRetry} />
  ) : (
    <Loading label="Loading activity" />
  );
}

export function AgentDetailsView({
  description,
  instructions,
  model,
  approvals,
  where,
  skills,
  connectors,
  onMemory,
  onDelete,
}: {
  readonly description: string;
  readonly instructions: string;
  readonly model: string;
  readonly approvals: "ask" | "follow";
  readonly where: string;
  readonly skills: string;
  readonly connectors: string;
  readonly onMemory: () => void;
  readonly onDelete?: () => void;
}) {
  return (
    <>
      <View style={styles.gap} />
      <Group>
        <Row title="Description" detail={description || "None"} />
        <Row title="Instructions" detail={instructions || "None"} detailLines={6} />
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row title="Model" value={model} />
        <Row title="Approvals" value={approvals === "ask" ? "Asks first" : "Follows the mission"} />
        <Row title="Works in" value={where} />
        <Row title="Skills" value={skills} />
        <Row title="Connectors" value={connectors || "None"} />
        <Row title="Memory" trail="forward" onPress={onMemory} />
      </Group>
      {onDelete ? (
        <>
          <View style={styles.gap} />
          <Group>
            <Row title="Delete agent" tone="destructive" onPress={onDelete} />
          </Group>
        </>
      ) : null}
    </>
  );
}

export function DeleteAgentView({
  open,
  name,
  busy,
  onDelete,
  onClose,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly busy?: boolean;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Delete ${name}?`}
      onClose={onClose}
      footer={<Button label="Delete agent" tone="destructive" busy={busy} onPress={onDelete} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        Its chat, instructions and memory go away. Missions it owned stay, and what it wrote keeps
        its name.
      </Txt>
    </Sheet>
  );
}

export function AgentProfileView({
  name,
  title,
  avatar,
  part,
  sheet,
  onPart,
  onEdit,
  children,
}: {
  readonly name: string;
  readonly title: string;
  readonly avatar: ReactNode;
  readonly part: ProfilePart;
  readonly sheet?: ReactNode;
  readonly onPart: (part: ProfilePart) => void;
  readonly onEdit?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Screen
      header={
        <NavBar
          title={name}
          actions={
            onEdit ? <IconButton icon="edit" label={`Edit ${name}`} onPress={onEdit} /> : null
          }
        />
      }
    >
      <View style={styles.head}>
        {avatar}
        <Txt variant="heading">{name}</Txt>
        <Txt variant="small" tone="mutedForeground" style={styles.center}>
          {title}
        </Txt>
      </View>
      <Segmented
        value={part}
        onChange={onPart}
        options={[
          { id: "missions", label: "Missions" },
          { id: "activity", label: "Activity" },
          { id: "details", label: "Details" },
        ]}
      />
      {children}
      {sheet}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: "center", gap: 4, paddingHorizontal: 24, paddingBottom: 8 },
  center: { textAlign: "center" },
  gap: { height: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
