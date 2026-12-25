import { listNames } from "@chef/client-runtime/names";
import type { InstalledPlugin } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@chef/ui/components/item";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";

import { desktop } from "../../../shared/api";
import { type OverrideStatus, usePluginHost } from "../../../shared/plugins";
import { CommandError } from "../../../shared/ui/command-error";
import { startDaemonParts } from "../model/actions";
import { ready, useMarketplaceStore } from "../model/store";

const statusLabels: Record<OverrideStatus, string> = {
  on: "On",
  missing: "Not in this Chef",
  changed: "Changed in Chef",
};

const statusHelp: Record<OverrideStatus, string | null> = {
  on: null,
  missing: "This version of Chef has nothing at this address, so the change is off.",
  changed:
    "Chef changed this part, or several parts share the address. Copy the address again with Inspect interface.",
};

function useRunning(id: string) {
  return usePluginHost((state) => state.running).find((plugin) => plugin.id === id);
}

export function PluginStatus({ plugin, summary }: { plugin: InstalledPlugin; summary: string }) {
  const running = useRunning(plugin.id);
  const off = [...(running?.overrides ?? []), ...(plugin.daemon?.overrides ?? [])].filter(
    (override) => override.status !== "on",
  ).length;

  const problem =
    plugin.problem ??
    (plugin.enabled
      ? (plugin.daemon?.problem ??
        running?.problem ??
        (off > 0 ? `${off} of its changes ${off === 1 ? "is" : "are"} off in this Chef` : null))
      : null);

  return problem ? <span className="text-destructive">{problem}</span> : summary;
}

export function PluginChangesDialog({
  plugin,
  onClose,
}: {
  plugin: InstalledPlugin;
  onClose(): void;
}) {
  const running = usePluginHost((state) => state.running);
  const installed = ready(useMarketplaceStore((state) => state.plugins))?.plugins ?? [];
  const current = running.find((item) => item.id === plugin.id);
  const overrides = [...(current?.overrides ?? []), ...(plugin.daemon?.overrides ?? [])];
  const problem = plugin.problem ?? plugin.daemon?.problem ?? current?.problem;

  const everywhere = [
    ...running,
    ...installed.flatMap(({ id, daemon }) => (daemon ? [{ id, overrides: daemon.overrides }] : [])),
  ];

  const others = (address: string) =>
    everywhere.flatMap((item) =>
      item.id !== plugin.id &&
      item.overrides.some((override) => override.address === address && override.status === "on")
        ? [item.id]
        : [],
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>What {plugin.name} changes</DialogTitle>
          <DialogDescription>
            {overrides.length > 0
              ? "The parts of Chef it overrides. Its code can also do more than this list shows."
              : "It overrides no part of Chef right now."}
          </DialogDescription>
        </DialogHeader>
        {problem && <CommandError message={problem} />}
        <ul className="grid gap-2">
          {overrides.map(({ address, status }, index) => {
            const shared = others(address);

            return (
              <li key={index}>
                <Item variant="outline" size="sm">
                  <ItemContent className="min-w-0">
                    <ItemTitle className="break-all">{address}</ItemTitle>
                    {(statusHelp[status] || shared.length > 0) && (
                      <ItemDescription>
                        {statusHelp[status] ?? `Also changed by ${listNames(shared)}.`}
                      </ItemDescription>
                    )}
                  </ItemContent>
                  <ItemActions>
                    <Badge variant={status === "on" ? "secondary" : "destructive"}>
                      {statusLabels[status]}
                    </Badge>
                  </ItemActions>
                </Item>
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export function SafeModeNotice() {
  const safeMode = usePluginHost((state) => state.safeMode);

  if (!safeMode) return null;

  return (
    <Alert role="status">
      <IconGuardrail aria-hidden="true" />
      <AlertTitle>Chef is in safe mode</AlertTitle>
      <AlertDescription>
        {safeMode === "failed-start"
          ? "Chef didn’t finish starting with your plug-ins, so their interfaces are off. Turn off the one you suspect, then leave safe mode."
          : "Plug-ins are off, in the interface and in Chef’s local service. Pi extensions still load in conversations."}
        <div className="mt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => desktop.setSafeMode(false)}
          >
            Leave safe mode
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

export function DaemonSafeModeNotice() {
  const safeMode = usePluginHost((state) => state.daemonSafeMode);
  const starting = useMarketplaceStore((state) => state.running.has("plugins:toggle"));

  if (safeMode?.reason !== "failed-start") return null;

  return (
    <Alert role="status">
      <IconGuardrail aria-hidden="true" />
      <AlertTitle>Plug-ins are off in Chef’s local service</AlertTitle>
      <AlertDescription>
        It didn’t finish starting twice in a row
        {safeMode.plugin ? `, the last time while starting “${safeMode.plugin}”` : ""}. Turn off the
        plug-in you suspect, then turn the others back on.
        <div className="mt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={starting}
            onClick={() => void startDaemonParts()}
          >
            Turn plug-ins back on
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
