import { Button } from "@chef/ui/components/button";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { SettingsPage } from "./SettingsLayout";

const pluginsLink = <Link to="/marketplace/plugins" search={{ view: "installed" }} />;

export function NoPluginSettingsView({
  pluginId,
  safeMode,
}: {
  pluginId: string;
  safeMode: boolean;
}) {
  return (
    <SettingsPage
      eyebrow="Plug-ins"
      title="No settings here"
      description={
        safeMode
          ? `Chef is in safe mode, so the settings of “${pluginId}” are off. Leave safe mode to open them.`
          : `The plug-in “${pluginId}” is off, or it has no settings.`
      }
    >
      <Button variant="outline" nativeButton={false} className="self-start" render={pluginsLink}>
        Open plug-ins
      </Button>
    </SettingsPage>
  );
}

export function StoppedPluginSection({ title, pluginName }: { title: string; pluginName: string }) {
  return (
    <p className="text-body text-muted-foreground">
      {title} stopped working. The error is on {pluginName}’s row in Marketplace › Plug-ins.
    </p>
  );
}

export function PluginSettingsView({ name, children }: { name: string; children: ReactNode }) {
  return (
    <SettingsPage
      eyebrow="Plug-ins"
      title={name}
      description="These settings come from the plug-in."
    >
      {children}
    </SettingsPage>
  );
}
