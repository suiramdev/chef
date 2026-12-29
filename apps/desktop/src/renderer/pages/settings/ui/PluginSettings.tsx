import { PluginPart, usePluginHost } from "../../../shared/plugins";
import {
  NoPluginSettingsView,
  PluginSettingsView,
  StoppedPluginSection,
} from "./PluginSettingsView";
import { SettingsSection } from "./SettingsLayout";

export function PluginSettings({ pluginId }: { pluginId: string }) {
  const sections = usePluginHost((state) => state.additions.sections.settings).filter(
    (section) => section.pluginId === pluginId,
  );

  const safeMode = usePluginHost((state) => state.safeMode);
  const [first] = sections;

  if (!first) return <NoPluginSettingsView pluginId={pluginId} safeMode={Boolean(safeMode)} />;

  return (
    <PluginSettingsView name={first.pluginName}>
      {sections.map((section) => (
        <SettingsSection key={section.key} title={section.title}>
          <PluginPart
            onFailure={section.onFailure}
            fallback={
              <StoppedPluginSection title={section.title} pluginName={section.pluginName} />
            }
          >
            <section.component />
          </PluginPart>
        </SettingsSection>
      ))}
    </PluginSettingsView>
  );
}
