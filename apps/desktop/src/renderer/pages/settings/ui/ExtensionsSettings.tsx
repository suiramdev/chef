import type { PiExtensionCatalog, PiExtensionEntry } from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Switch } from "@chef/ui/components/switch";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { SettingsPage, SettingsRow, SettingsSection, settingsCard } from "./SettingsLayout";

type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; catalog: PiExtensionCatalog };

export function ExtensionsSettings() {
  const { view } = useDesktopState();

  if (view.status !== "ready") return null;

  return <ExtensionsCatalog />;
}

function ExtensionsCatalog() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [running, setRunning] = useState<string | null>(null);

  const refresh = useCallback(() => {
    desktop.piExtensionCatalog().then(
      (catalog) => setLoad({ status: "ready", catalog }),
      (cause: unknown) => setLoad({ status: "error", message: userMessage(cause) }),
    );
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function toggle(extension: PiExtensionEntry, enabled: boolean) {
    setRunning(extension.path);

    try {
      setLoad({
        status: "ready",
        catalog: await desktop.setPiExtensionEnabled(extension.path, enabled),
      });
    } catch (failure) {
      toast.error(userMessage(failure));
      refresh();
    } finally {
      setRunning(null);
    }
  }

  const catalog = load.status === "ready" ? load.catalog : null;

  return (
    <SettingsPage
      eyebrow="Capabilities"
      title="Extensions"
      description="Pi extensions add tools, commands and hooks to every new conversation. Changes apply to the next message."
      actions={
        catalog && (
          <Button type="button" variant="ghost" size="sm" onClick={refresh}>
            Refresh
          </Button>
        )
      }
    >
      {load.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn’t load extensions</AlertTitle>
          <AlertDescription>{load.message}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="sm" onClick={refresh}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <SettingsSection
          title="Installed"
          description={
            catalog
              ? `Add a .ts or .js file, a folder with an index file, or a package with a pi manifest to ${catalog.directory}. Extensions run with your permissions; only add ones you trust.`
              : undefined
          }
        >
          {catalog ? (
            catalog.extensions.length === 0 ? (
              <div className={settingsCard}>
                <p className="px-4 py-3 text-sm text-muted-foreground">
                  No extensions yet. Add one to the folder above, then refresh.
                </p>
              </div>
            ) : (
              <ul aria-label="Installed extensions" className={settingsCard}>
                {catalog.extensions.map((extension) => (
                  <li key={extension.path}>
                    <SettingsRow
                      title={<span className="break-all">{extension.name}</span>}
                      description={<span className="break-all">{extension.path}</span>}
                    >
                      <Switch
                        aria-label={`Enable ${extension.name}`}
                        checked={extension.enabled}
                        disabled={running !== null}
                        onCheckedChange={(enabled) => void toggle(extension, enabled)}
                      />
                    </SettingsRow>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className={settingsCard} aria-busy="true" aria-label="Loading extensions">
              {[0, 1].map((index) => (
                <div
                  key={index}
                  className="flex min-h-14 flex-col justify-center gap-1.5 px-4 py-3"
                >
                  <Skeleton className="h-3.5 w-32" />
                  <Skeleton className="h-3 w-64" />
                </div>
              ))}
            </div>
          )}
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
