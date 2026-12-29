import { router } from "expo-router";
import { useState } from "react";

import { setPreferences, usePreferences } from "../../model/preferences";
import { liveProjects, useEnvironments, useSettingsServer } from "../../model/use-environments";
import { allows } from "../../model/use-environments";
import {
  AppearanceSheet,
  MachineNameSheet,
  ServerSettingsView,
  SettingsView,
} from "../../screens/settings/index-view";
import { useSave } from "../../settings/parts";
import { PickSheet } from "../../ui/pick-sheet";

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
    <SettingsView
      appearance={appearance}
      notifies={notifyApprovals || notifyFinished}
      servers={all.length}
      onAppearance={() => setSheet("appearance")}
      onNotifications={() => router.push("/settings/notifications")}
      onServers={() => router.push("/servers")}
      server={
        environment ? (
          <ServerSettingsView
            server={environment.label}
            projects={liveProjects(snapshot).length}
            machine={snapshot?.machine.name}
            editable={admin}
            onChange={all.length > 1 ? () => setSheet("server") : undefined}
            onProjects={() => router.push("/settings/projects")}
            onModels={() => router.push("/settings/models")}
            onBehavior={() => router.push("/settings/behavior")}
            onRephrase={() => router.push("/settings/rephrase")}
            onSourceControl={() => router.push("/settings/source-control")}
            onDevices={() => router.push("/settings/devices")}
            onName={
              admin && !disabled
                ? () => {
                    setName(snapshot.machine.name);
                    setSheet("name");
                  }
                : undefined
            }
          />
        ) : null
      }
      sheets={
        <>
          <AppearanceSheet
            open={sheet === "appearance"}
            value={appearance}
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
          <MachineNameSheet
            open={sheet === "name"}
            name={name}
            busy={busy}
            onName={setName}
            onClose={() => setSheet(null)}
            onSave={() =>
              void save({ type: "rename-machine", name: name.trim() }).then(
                (done) => done && setSheet(null),
              )
            }
          />
        </>
      }
    />
  );
}
