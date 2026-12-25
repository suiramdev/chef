import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { type Preferences, setPreferences, usePreferences } from "../../model/preferences";
import { liveProjects, useEnvironments, useSettingsServer } from "../../model/use-environments";
import { allows } from "../../model/use-environments";
import { useSave } from "../../settings/parts";
import { Button } from "../../ui/controls";
import { Field } from "../../ui/field";
import { Group, Note, Row, SectionHeader } from "../../ui/list";
import { PickSheet } from "../../ui/pick-sheet";
import { NavBar, Screen } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";

const appearances: ReadonlyArray<{
  readonly value: Preferences["appearance"];
  readonly label: string;
}> = [
  { value: "system", label: "Same as the phone" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export default function SettingsScreen() {
  const all = useEnvironments();
  const environment = useSettingsServer();
  const { appearance, notifyApprovals, notifyFinished } = usePreferences();
  const [sheet, setSheet] = useState<"appearance" | "server" | "name" | null>(null);
  const [name, setName] = useState("");
  const { busy, save } = useSave(environment?.key ?? "");
  const snapshot = environment?.snapshot ?? null;
  const admin = allows(environment, "admin") && environment?.state === "connected";
  const disabled = !snapshot;

  return (
    <Screen header={<NavBar title="Settings" />}>
      <SectionHeader title="This phone" />
      <Group>
        <Row
          icon="background"
          title="Appearance"
          value={appearances.find((entry) => entry.value === appearance)?.label}
          trail="choose"
          onPress={() => setSheet("appearance")}
        />
        <Row
          icon="notify"
          title="Notifications"
          value={notifyApprovals || notifyFinished ? "On" : "Off"}
          trail="forward"
          onPress={() => router.push("/settings/notifications")}
        />
        <Row
          icon="laptop"
          title="Servers"
          value={String(all.length)}
          trail="forward"
          onPress={() => router.push("/servers")}
        />
      </Group>
      {environment ? (
        <>
          <SectionHeader
            title={`On ${environment.label}`}
            action={
              all.length > 1 ? (
                <Button label="Change" size="sm" tone="ghost" onPress={() => setSheet("server")} />
              ) : undefined
            }
          />
          <Group>
            <Row
              icon="folder-open"
              title="Projects"
              value={String(liveProjects(snapshot).length)}
              trail="forward"
              onPress={() => router.push("/settings/projects")}
            />
            <Row
              icon="model"
              title="Models and accounts"
              trail="forward"
              onPress={() => router.push("/settings/models")}
            />
            <Row
              icon="shield"
              title="Behavior"
              trail="forward"
              onPress={() => router.push("/settings/behavior")}
            />
            <Row
              icon="enhance"
              title="Rephrase"
              trail="forward"
              onPress={() => router.push("/settings/rephrase")}
            />
            <Row
              icon="git-branch"
              title="Source control"
              trail="forward"
              onPress={() => router.push("/settings/source-control")}
            />
            <Row
              icon="qr-code"
              title="Devices"
              trail="forward"
              onPress={() => router.push("/settings/devices")}
            />
            <Row
              title="Name"
              detail="How it appears on every device"
              value={snapshot?.machine.name}
              trail={admin ? "forward" : undefined}
              onPress={
                admin && !disabled
                  ? () => {
                      setName(snapshot.machine.name);
                      setSheet("name");
                    }
                  : undefined
              }
            />
          </Group>
          <Note>These apply to everyone who uses this server.</Note>
        </>
      ) : null}
      <View style={styles.gap} />
      <PickSheet
        open={sheet === "appearance"}
        title="Appearance"
        value={appearance}
        options={appearances}
        onClose={() => setSheet(null)}
        onPick={(value) => {
          setSheet(null);
          setPreferences({ appearance: value });
        }}
      />
      <PickSheet
        open={sheet === "server"}
        title="Server"
        value={environment?.key}
        options={all.map((entry) => ({ value: entry.key, label: entry.label }))}
        onClose={() => setSheet(null)}
        onPick={(settingsServer) => {
          setSheet(null);
          setPreferences({ settingsServer });
        }}
      />
      <Sheet
        open={sheet === "name"}
        title="Name of this computer"
        onClose={() => setSheet(null)}
        footer={
          <Button
            label="Save"
            busy={busy}
            disabled={!name.trim()}
            onPress={() =>
              void save({ type: "rename-machine", name: name.trim() }).then(
                (done) => done && setSheet(null),
              )
            }
          />
        }
      >
        <View style={styles.form}>
          <Field label="Name" autoFocus maxLength={64} value={name} onChangeText={setName} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { height: 12 }, form: { paddingHorizontal: 16 } });
