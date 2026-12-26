import { useDesktopState } from "../../../shared/api";
import { thisComputer } from "../model/devices";
import { DevicesSection } from "./DevicesSection";
import { ServersSection } from "./ServersSection";
import { SettingsPage } from "./SettingsLayout";

export function ConnectionsSettings() {
  const { view } = useDesktopState();
  const here = view.status === "ready" ? thisComputer(view.snapshot.machine.platform) : null;

  return (
    <SettingsPage
      title="Connections"
      description={`The computers Chef works on, and the devices that can use ${here ?? "this computer"}.`}
    >
      <ServersSection />
      <DevicesSection />
    </SettingsPage>
  );
}
