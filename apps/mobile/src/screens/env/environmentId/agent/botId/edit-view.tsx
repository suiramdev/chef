import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { themed } from "../../../../../lib/theme";
import { Button, Switch } from "../../../../../ui/controls";
import { Empty } from "../../../../../ui/feedback";
import { Field } from "../../../../../ui/field";
import { Group, Row, SectionHeader } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";

export function MissingAgentView() {
  return (
    <Screen header={<NavBar title="Agent" close />}>
      <Empty icon="chef-hat" title="Agent not found" />
    </Screen>
  );
}

export function AvatarOptionView({
  label,
  chosen,
  onPick,
  children,
}: {
  readonly label: string;
  readonly chosen: boolean;
  readonly onPick: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: chosen }}
      onPress={onPick}
      style={[styles.shape, chosen && styles.chosen]}
    >
      {children}
    </Pressable>
  );
}

export function ColorOptionView({
  label,
  color,
  chosen,
  onPick,
}: {
  readonly label: string;
  readonly color: string;
  readonly chosen: boolean;
  readonly onPick: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: chosen }}
      hitSlop={5}
      onPress={onPick}
      style={[styles.ring, chosen && styles.chosen]}
    >
      <View style={[styles.color, { backgroundColor: color }]} />
    </Pressable>
  );
}

export function AvatarSheetView({
  open,
  avatar,
  shapes,
  colors,
  eyes,
  onRandom,
  onClose,
}: {
  readonly open: boolean;
  readonly avatar: ReactNode;
  readonly shapes: ReactNode;
  readonly colors: ReactNode;
  readonly eyes: ReactNode;
  readonly onRandom: () => void;
  readonly onClose: () => void;
}) {
  const styles = useStyles();

  return (
    <Sheet
      open={open}
      title="Avatar"
      onClose={onClose}
      footer={<Button label="Done" onPress={onClose} />}
    >
      <View style={styles.preview}>
        {avatar}
        <Button label="Random" icon="shuffle" size="sm" tone="secondary" onPress={onRandom} />
      </View>
      <SectionHeader title="Shape" />
      <View style={styles.shapes}>{shapes}</View>
      <SectionHeader title="Color" />
      <View style={styles.colors}>{colors}</View>
      <SectionHeader title="Eyes" />
      <View style={styles.shapes}>{eyes}</View>
    </Sheet>
  );
}

export function EditAgentView({
  creating,
  server,
  avatar,
  name,
  title,
  description,
  instructions,
  model,
  asks,
  where,
  skills,
  connectors,
  saving,
  disabled,
  onSave,
  onAvatar,
  onName,
  onTitle,
  onDescription,
  onInstructions,
  onModel,
  onAsks,
  onWhere,
  onSkills,
  onConnectors,
  children,
}: {
  readonly creating: boolean;
  readonly server: string;
  readonly avatar: ReactNode;
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly instructions: string;
  readonly model: string;
  readonly asks: boolean;
  readonly where: string;
  readonly skills: string;
  readonly connectors: string;
  readonly saving?: boolean;
  readonly disabled?: boolean;
  readonly onSave: () => void;
  readonly onAvatar: () => void;
  readonly onName: (name: string) => void;
  readonly onTitle: (title: string) => void;
  readonly onDescription: (description: string) => void;
  readonly onInstructions: (instructions: string) => void;
  readonly onModel: () => void;
  readonly onAsks: (asks: boolean) => void;
  readonly onWhere: () => void;
  readonly onSkills: () => void;
  readonly onConnectors: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Screen
      header={
        <NavBar
          title={creating ? "New agent" : "Edit agent"}
          subtitle={server}
          close
          actions={
            <Button label="Save" size="sm" busy={saving} disabled={disabled} onPress={onSave} />
          }
        />
      }
    >
      <View style={styles.preview}>
        {avatar}
        <Button label="Change avatar" size="sm" tone="secondary" onPress={onAvatar} />
      </View>
      <View style={styles.form}>
        <Field
          label="Name"
          value={name}
          maxLength={64}
          onChangeText={onName}
          placeholder="Dev"
          help={name.trim() ? `You mention it as @${name.trim()}` : undefined}
        />
        <Field
          label="Title"
          value={title}
          maxLength={120}
          onChangeText={onTitle}
          placeholder="Software developer"
        />
        <Field
          label="Description"
          value={description}
          maxLength={1024}
          onChangeText={onDescription}
          placeholder="What it’s for"
        />
        <Field
          label="Instructions"
          area
          value={instructions}
          maxLength={16384}
          onChangeText={onInstructions}
          placeholder="How it works, and what it must not do"
        />
      </View>
      <Group>
        <Row title="Model" value={model} trail="choose" onPress={onModel} />
        <Row
          title="Always ask before acting"
          detail="Off follows the mission’s setting"
          control={<Switch label="Always ask before acting" value={asks} onChange={onAsks} />}
        />
      </Group>
      <View style={styles.gap} />
      <Group>
        <Row title="Where it works" value={where} trail="forward" onPress={onWhere} />
        <Row title="Skills" value={skills} trail="forward" onPress={onSkills} />
        <Row title="Connectors" value={connectors} trail="forward" onPress={onConnectors} />
      </Group>
      {children}
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    preview: { alignItems: "center", gap: 10, paddingTop: 4, paddingBottom: 14 },
    form: { paddingHorizontal: 16, gap: 16, paddingBottom: 18 },
    gap: { height: 12 },
    shapes: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
    shape: {
      width: "22.7%",
      height: 64,
      borderRadius: 14,
      borderWidth: 2,
      borderColor: "transparent",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.active,
    },
    chosen: { borderColor: colors.foreground },
    colors: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
    ring: { padding: 3, borderRadius: 21, borderWidth: 2, borderColor: "transparent" },
    color: { width: 32, height: 32, borderRadius: 16 },
  }),
);
