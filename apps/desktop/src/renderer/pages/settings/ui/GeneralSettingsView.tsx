import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { IconMonitor } from "@pixilui/icons/react/monitor";
import type { ReactNode, Ref } from "react";

import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

export function MachineNameForm({
  inputRef,
  name,
  pending,
  error,
  onNameChange,
  onSave,
  onCancel,
}: {
  inputRef?: Ref<HTMLInputElement>;
  name: string;
  pending: boolean;
  error: string | null;
  onNameChange(name: string): void;
  onSave(): void;
  onCancel(): void;
}) {
  return (
    <form
      className="space-y-3 px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <label htmlFor="machine-name" className="block text-sm font-medium">
        Name for this computer
      </label>
      <Input
        ref={inputRef}
        autoFocus
        id="machine-name"
        name="machineName"
        autoComplete="off"
        maxLength={64}
        value={name}
        disabled={pending}
        aria-invalid={error !== null}
        aria-describedby={error ? "machine-name-error" : undefined}
        onChange={(event) => onNameChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !pending) onCancel();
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
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          Cancel rename
        </Button>
      </div>
    </form>
  );
}

export function MachineNameRow({
  buttonRef,
  name,
  onRename,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  name: string;
  onRename(): void;
}) {
  return (
    <SettingsRow
      icon={<IconMonitor />}
      title={<span data-testid="machine-name">{name}</span>}
      description="How this computer appears in Chef on your other devices."
    >
      <Button
        ref={buttonRef}
        type="button"
        variant="outline"
        size="sm"
        aria-label={`Rename ${name}`}
        onClick={onRename}
      >
        Rename
      </Button>
    </SettingsRow>
  );
}

export function GeneralSettingsView({
  machineId,
  announcement,
  updates,
  children,
}: {
  machineId: string;
  announcement: string;
  updates?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Preferences"
      title="General"
      description="This computer and how Chef identifies it."
    >
      <SettingsSection
        title="Machine"
        description="Chef runs on this computer. Your projects and missions stay here."
      >
        <SettingsCard>
          {children}
          <SettingsRow
            icon={<IconMonitor />}
            title="Machine ID"
            description="Identifies this installation. It stays the same across restarts."
          >
            <code
              data-testid="machine-id"
              className="min-w-0 rounded-md bg-muted px-2 py-1 font-mono text-xs break-all text-muted-foreground"
            >
              {machineId}
            </code>
          </SettingsRow>
        </SettingsCard>
        <p role="status" className="sr-only">
          {announcement}
        </p>
      </SettingsSection>
      {updates}
    </SettingsPage>
  );
}
