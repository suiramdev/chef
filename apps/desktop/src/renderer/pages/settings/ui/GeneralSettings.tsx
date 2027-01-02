import { useEffect, useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { GeneralSettingsView, MachineNameForm, MachineNameRow } from "./GeneralSettingsView";
import { MenuBarSetting } from "./MenuBarSetting";
import { UpdateSettings } from "./UpdateSettings";

export function GeneralSettings() {
  const { view } = useDesktopState();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const renameButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef<"rename" | "name" | null>(null);

  useEffect(() => {
    if (pending || !restoreFocus.current) return;
    (restoreFocus.current === "rename" ? renameButton : nameInput).current?.focus();
    restoreFocus.current = null;
  });

  if (view.status !== "ready") return null;
  const machine = view.snapshot.machine;

  const stopEditing = () => {
    setEditing(false);
    setError(null);
    restoreFocus.current = "rename";
  };

  const saveName = async () => {
    if (pending) return;
    const value = name.trim();

    if (!value || value.length > 64) {
      setError("Enter a name between 1 and 64 characters.");
      nameInput.current?.focus();

      return;
    }

    setPending(true);
    setError(null);

    try {
      await desktop.request({ type: "rename-machine", name: value });
      setEditing(false);
      setAnnouncement(`Renamed this computer to ${value}.`);
      restoreFocus.current = "rename";
    } catch (cause) {
      setError(userMessage(cause));
      restoreFocus.current = "name";
    } finally {
      setPending(false);
    }
  };

  return (
    <GeneralSettingsView
      machineId={machine.id}
      announcement={announcement}
      menuBar={
        machine.platform === "darwin" && <MenuBarSetting settings={view.snapshot.threadSettings} />
      }
      updates={<UpdateSettings />}
    >
      {editing ? (
        <MachineNameForm
          inputRef={nameInput}
          name={name}
          pending={pending}
          error={error}
          onNameChange={setName}
          onSave={() => void saveName()}
          onCancel={stopEditing}
        />
      ) : (
        <MachineNameRow
          buttonRef={renameButton}
          name={machine.name}
          onRename={() => {
            setName(machine.name);
            setError(null);
            setEditing(true);
          }}
        />
      )}
    </GeneralSettingsView>
  );
}
