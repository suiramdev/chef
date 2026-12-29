import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button } from "../../ui/controls";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { PickSheet, type PickOption } from "../../ui/pick-sheet";
import { NavBar, Screen } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";

export type Appearance = "system" | "light" | "dark";

const appearances: ReadonlyArray<PickOption<Appearance>> = [
  { value: "system", label: "Same as the phone" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function SettingsView({
  appearance,
  notifies,
  servers,
  onAppearance,
  onNotifications,
  onServers,
  server,
  sheets,
}: {
  readonly appearance: Appearance;
  readonly notifies: boolean;
  readonly servers: number;
  readonly onAppearance: () => void;
  readonly onNotifications: () => void;
  readonly onServers: () => void;
  readonly server?: ReactNode;
  readonly sheets?: ReactNode;
}) {
  return (
    <Screen header={<NavBar title="Settings" />}>
      <SectionHeader title="This phone" />
      <Group>
        <Row
          icon="background"
          title="Appearance"
          value={appearances.find((entry) => entry.value === appearance)?.label}
          trail="choose"
          onPress={onAppearance}
        />
        <Row
          icon="notify"
          title="Notifications"
          value={notifies ? "On" : "Off"}
          trail="forward"
          onPress={onNotifications}
        />
        <Row
          icon="laptop"
          title="Servers"
          value={String(servers)}
          trail="forward"
          onPress={onServers}
        />
      </Group>
      {server}
      <View style={styles.gap} />
      {sheets}
    </Screen>
  );
}

export function ServerSettingsView({
  server,
  projects,
  machine,
  editable,
  onChange,
  onProjects,
  onModels,
  onBehavior,
  onRephrase,
  onSourceControl,
  onDevices,
  onName,
}: {
  readonly server: string;
  readonly projects: number;
  readonly machine?: string;
  readonly editable: boolean;
  readonly onChange?: () => void;
  readonly onProjects: () => void;
  readonly onModels: () => void;
  readonly onBehavior: () => void;
  readonly onRephrase: () => void;
  readonly onSourceControl: () => void;
  readonly onDevices: () => void;
  readonly onName?: () => void;
}) {
  return (
    <>
      <SectionHeader
        title={`On ${server}`}
        action={
          onChange ? <Button label="Change" size="sm" tone="ghost" onPress={onChange} /> : undefined
        }
      />
      <Group>
        <Row
          icon="folder-open"
          title="Projects"
          value={String(projects)}
          trail="forward"
          onPress={onProjects}
        />
        <Row icon="model" title="Models and accounts" trail="forward" onPress={onModels} />
        <Row icon="shield" title="Behavior" trail="forward" onPress={onBehavior} />
        <Row icon="enhance" title="Rephrase" trail="forward" onPress={onRephrase} />
        <Row icon="git-branch" title="Source control" trail="forward" onPress={onSourceControl} />
        <Row icon="qr-code" title="Devices" trail="forward" onPress={onDevices} />
        <Row
          title="Name"
          detail="How it appears on every device"
          value={machine}
          trail={editable ? "forward" : undefined}
          onPress={onName}
        />
      </Group>
      <Note>These apply to everyone who uses this server.</Note>
    </>
  );
}

export function AppearanceSheet({
  open,
  value,
  onClose,
  onPick,
}: {
  readonly open: boolean;
  readonly value: Appearance;
  readonly onClose: () => void;
  readonly onPick: (value: Appearance) => void;
}) {
  return (
    <PickSheet
      open={open}
      title="Appearance"
      value={value}
      options={appearances}
      onClose={onClose}
      onPick={onPick}
    />
  );
}

export function MachineNameSheet({
  open,
  name,
  busy = false,
  onName,
  onClose,
  onSave,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly busy?: boolean;
  readonly onName: (name: string) => void;
  readonly onClose: () => void;
  readonly onSave: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Name of this computer"
      onClose={onClose}
      footer={<Button label="Save" busy={busy} disabled={!name.trim()} onPress={onSave} />}
    >
      <View style={styles.form}>
        <Field label="Name" autoFocus maxLength={64} value={name} onChangeText={onName} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({ gap: { height: 12 }, form: { paddingHorizontal: 16 } });
