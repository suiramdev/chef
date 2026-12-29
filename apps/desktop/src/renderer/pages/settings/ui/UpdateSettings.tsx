import { plural } from "@chef/client-runtime/plural";

import { type AppUpdate, desktop, useBusyMissionIds } from "../../../shared/api";
import { useAppUpdate } from "../../../shared/model";
import { UpdateSettingsView, type UpdateStep } from "./UpdateSettingsView";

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

function stepOf(update: AppUpdate): UpdateStep {
  switch (update.status) {
    case "available":
      return update.manual ? "download" : "update";
    case "ready":
      return "restart";
    case "idle":
      return "check";
    case "disabled":
    case "checking":
    case "downloading":
      return update.status;
  }
}

export function UpdateSettings() {
  const update = useAppUpdate();
  const running = useBusyMissionIds().size;

  if (!update) return null;

  return (
    <UpdateSettingsView
      currentVersion={update.currentVersion}
      progress={progress(update, running)}
      step={stepOf(update)}
      onDownload={() => {
        if (update.status === "available") window.open(update.url, "_blank", "noreferrer");
      }}
      onApply={desktop.applyAppUpdate}
      onCheck={desktop.checkForAppUpdate}
    />
  );
}
