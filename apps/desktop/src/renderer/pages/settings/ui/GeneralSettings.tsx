import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconBell } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBell";
import { IconImac } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImac";
import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { useEffect, useRef, useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useArchiveConfirmation, useNotificationSettings } from "../../../shared/model";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";
import { ThreadSettings } from "./ThreadSettings";

function NotificationSettings() {
  const { enabled, setEnabled } = useNotificationSettings();

  return (
    <SettingsSection
      title="Notifications"
      description="Get a desktop notification when a mission needs you and you're not watching it."
    >
      <div className={settingsCard}>
        <SettingsRow
          icon={<IconBell />}
          title="Desktop notifications"
          description="Notifies on approvals and finished runs, only when the mission isn't in front of you. Off when you're watching its thread."
        >
          <Switch
            checked={enabled}
            aria-label="Desktop notifications"
            onCheckedChange={setEnabled}
          />
        </SettingsRow>
      </div>
    </SettingsSection>
  );
}

function ConfirmationSettings() {
  const mission = useArchiveConfirmation("mission");
  const project = useArchiveConfirmation("project");

  return (
    <SettingsSection
      title="Confirmations"
      description="Re-enable the confirmation dialogs you dismissed with “Don’t ask again”."
    >
      <div className={settingsCard}>
        <SettingsRow
          icon={<IconArchive />}
          title="Confirm archiving a mission"
          description="Ask before a mission is hidden from the sidebar."
        >
          <Switch
            checked={mission.enabled}
            aria-label="Confirm archiving a mission"
            onCheckedChange={mission.setEnabled}
          />
        </SettingsRow>
        <SettingsRow
          icon={<IconArchive />}
          title="Confirm archiving a project"
          description="Ask before a project and its missions are hidden."
        >
          <Switch
            checked={project.enabled}
            aria-label="Confirm archiving a project"
            onCheckedChange={project.setEnabled}
          />
        </SettingsRow>
      </div>
    </SettingsSection>
  );
}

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
    <SettingsPage
      title="General"
      description="This computer and the local service that keeps your work running."
    >
      <SettingsSection
        title="Machine"
        description="Chef runs on this computer. Your projects and missions stay here."
      >
        <div className={settingsCard}>
          {editing ? (
            <form
              className="space-y-3 px-4 py-3"
              onSubmit={(event) => {
                event.preventDefault();
                void saveName();
              }}
            >
              <label htmlFor="machine-name" className="block text-sm font-medium">
                Name for this computer
              </label>
              <Input
                ref={nameInput}
                autoFocus
                id="machine-name"
                name="machineName"
                autoComplete="off"
                maxLength={64}
                value={name}
                disabled={pending}
                aria-invalid={error !== null}
                aria-describedby={error ? "machine-name-error" : undefined}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && !pending) stopEditing();
                }}
              />
              {error && (
                <p id="machine-name-error" role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={pending}>
                  {pending && <Spinner />}Save name
                </Button>
                <Button type="button" variant="outline" disabled={pending} onClick={stopEditing}>
                  Cancel rename
                </Button>
              </div>
            </form>
          ) : (
            <SettingsRow
              icon={<IconImac />}
              title={<span data-testid="machine-name">{machine.name}</span>}
              description="How this computer appears in Chef on your other devices."
            >
              <Button
                ref={renameButton}
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Rename ${machine.name}`}
                onClick={() => {
                  setName(machine.name);
                  setError(null);
                  setEditing(true);
                }}
              >
                Rename
              </Button>
            </SettingsRow>
          )}
          <SettingsRow
            icon={<IconImac />}
            title="Machine ID"
            description="Identifies this installation. It stays the same across restarts."
          >
            <code
              data-testid="machine-id"
              className="min-w-0 rounded-md bg-muted px-2 py-1 font-mono text-xs break-all text-muted-foreground"
            >
              {machine.id}
            </code>
          </SettingsRow>
        </div>
        <p role="status" className="sr-only">
          {announcement}
        </p>
      </SettingsSection>
      <NotificationSettings />
      <ConfirmationSettings />
      <ThreadSettings settings={view.snapshot.threadSettings} />
    </SettingsPage>
  );
}
