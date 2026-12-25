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
  const off = running?.overrides.filter((override) => override.status !== "on").length ?? 0;
  const problem =
    plugin.problem ??
    (plugin.enabled
      ? (running?.problem ??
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
  const current = running.find((item) => item.id === plugin.id);
  const overrides = current?.overrides ?? [];
  const problem = plugin.problem ?? current?.problem;

  const others = (address: string) =>
    running.flatMap((item) =>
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
              ? "The parts of Chef’s interface it overrides. Its code can also do more than this list shows."
              : "It overrides no part of Chef’s interface right now."}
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
          : "Plug-in interfaces are off. Pi extensions still load in conversations."}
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
