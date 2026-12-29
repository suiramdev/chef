import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconUpgrade } from "@pixilui/icons/react/upgrade";

import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

export type UpdateStep =
  | "disabled"
  | "download"
  | "update"
  | "restart"
  | "check"
  | "checking"
  | "downloading";

type UpdateActions = { onDownload(): void; onApply(): void; onCheck(): void };

function UpdateAction({
  step,
  onDownload,
  onApply,
  onCheck,
}: UpdateActions & { step: UpdateStep }) {
  if (step === "disabled") return null;

  if (step === "download")
    return (
      <Button type="button" size="sm" onClick={onDownload}>
        Download
      </Button>
    );

  if (step === "update" || step === "restart")
    return (
      <Button type="button" size="sm" onClick={onApply}>
        {step === "restart" ? "Restart to update" : "Update"}
      </Button>
    );

  return (
    <Button type="button" variant="outline" size="sm" disabled={step !== "check"} onClick={onCheck}>
      {step !== "check" && <Spinner aria-hidden="true" role={undefined} />}
      {step === "downloading" ? "Downloading" : "Check for updates"}
    </Button>
  );
}

export function UpdateSettingsView({
  currentVersion,
  progress,
  ...action
}: UpdateActions & { currentVersion: string; progress: string; step: UpdateStep }) {
  return (
    <SettingsSection title="Updates" description="Chef tells you when a new version is out.">
      <SettingsCard>
        <SettingsRow
          icon={<IconUpgrade />}
          title={`Chef ${currentVersion}`}
          description={<span role="status">{progress}</span>}
        >
          <UpdateAction {...action} />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
