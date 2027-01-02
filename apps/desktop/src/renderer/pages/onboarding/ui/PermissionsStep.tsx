import { type ApprovalMode, threadApprovalMode } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { useState } from "react";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { useNotificationSettings } from "../../../shared/model";
import { useSetupNavigation } from "../model/navigation";
import { PermissionsStepView } from "./PermissionsStepView";
import { SetupPage } from "./SetupPage";
import { SetupFooterView } from "./SetupPageView";
import { PreviewApprovalView } from "./SetupPreviewView";

export function PermissionsStep() {
  const { view } = useDesktopState();
  const { next, back } = useSetupNavigation("permissions");
  const { enabled, setEnabled } = useNotificationSettings();
  const settings = view.status === "ready" ? view.snapshot.threadSettings : undefined;
  const [chosen, setChosen] = useState<ApprovalMode>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const saved = settings && threadApprovalMode(settings);
  const mode = chosen ?? saved ?? "auto";

  async function save() {
    if (busy || !settings) return;

    if (mode !== saved) {
      setBusy(true);
      setFailure(undefined);

      try {
        await desktop.request({
          type: "set-thread-settings",
          settings: { ...settings, approvalMode: mode },
        });
      } catch (cause) {
        setFailure(userMessage(cause));
        setBusy(false);

        return;
      }
    }

    next();
  }

  return (
    <SetupPage
      title="Choose when to be asked"
      description="Both choices are in Settings if you change your mind."
      preview={{ main: <PreviewApprovalView mode={mode} /> }}
      footer={
        <SetupFooterView onBack={back}>
          <Button type="button" loading={busy} onClick={() => void save()}>
            Continue
          </Button>
        </SetupFooterView>
      }
    >
      <PermissionsStepView
        mode={mode}
        notifications={enabled}
        disabled={busy}
        error={failure}
        onModeChange={setChosen}
        onNotificationsChange={setEnabled}
      />
    </SetupPage>
  );
}
