import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconUpgrade } from "@pixilui/icons/react/upgrade";

import { type AppUpdate, desktop, useBusyMissionIds } from "../../../shared/api";
import { useAppUpdate } from "../../../shared/model";
import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

function progress(update: AppUpdate, running: number): string {
  if (update.error) return update.error;

  switch (update.status) {
    case "available":
      return update.manual
        ? `Chef ${update.version} is available. Download it, then replace this copy of Chef.`
        : `Chef ${update.version} is available.`;
    case "downloading":
      return `Downloading Chef ${update.version}… ${update.percent}%`;
    case "ready":
      return running > 0
        ? `Chef ${update.version} is ready. Restarting stops ${plural(running, "running mission")}.`
        : `Chef ${update.version} is ready. Restart Chef to finish updating.`;
    case "checking":
      return "Checking for updates…";
    case "disabled":
      return "This build of Chef doesn’t update itself.";
    case "idle":
      return "Chef is up to date.";
  }
}

function UpdateAction({ update }: { update: AppUpdate }) {
  if (update.status === "disabled") return null;

  if (update.status === "available" && update.manual)
    return (
      <Button
        type="button"
        size="sm"
        onClick={() => window.open(update.url, "_blank", "noreferrer")}
      >
        Download
      </Button>
    );

  if (update.status === "available" || update.status === "ready")
    return (
      <Button type="button" size="sm" onClick={desktop.applyAppUpdate}>
        {update.status === "ready" ? "Restart to update" : "Update"}
      </Button>
    );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={update.status !== "idle"}
      onClick={desktop.checkForAppUpdate}
    >
      {update.status !== "idle" && <Spinner aria-hidden="true" role={undefined} />}
      {update.status === "downloading" ? "Downloading" : "Check for updates"}
    </Button>
  );
}

export function UpdateSettings() {
  const update = useAppUpdate();
  const running = useBusyMissionIds().size;

  if (!update) return null;

  return (
    <SettingsSection title="Updates" description="Chef tells you when a new version is out.">
      <SettingsCard>
        <SettingsRow
          icon={<IconUpgrade />}
          title={`Chef ${update.currentVersion}`}
          description={<span role="status">{progress(update, running)}</span>}
        >
          <UpdateAction update={update} />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
