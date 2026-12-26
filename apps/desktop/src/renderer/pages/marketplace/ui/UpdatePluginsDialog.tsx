import type { PackagePart, PiExtensionCatalog, PluginUpdate } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { LoadingText } from "@chef/ui/components/spinner";
import { useEffect, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { updatePlugins } from "../model/actions";
import { ready, type Resource, useMarketplaceStore } from "../model/store";

type PendingUpdate = { readonly sources: ReadonlyArray<string>; readonly label: string };

const addedParts: Record<PackagePart, string> = {
  app: "Adds a part that changes Chef’s interface. It stays off until you turn it on.",
  daemon: "Adds a part that runs in Chef’s local service. It stays off until you turn it on.",
  pi: "Adds a Pi extension. It loads in new conversations.",
};

const removedParts: Record<PackagePart, string> = {
  app: "No longer changes Chef’s interface.",
  daemon: "No longer runs in Chef’s local service.",
  pi: "No longer has a Pi extension.",
};

function UpdateChanges({ update }: { update: PluginUpdate }) {
  const { name, version, nextVersion, problem } = update;

  const parts = [
    ...update.addedParts.map((part) => addedParts[part]),
    ...update.removedParts.map((part) => removedParts[part]),
  ];

  const overrides = [
    ...update.addedOverrides.map((address) => ({ address, label: "New" })),
    ...update.removedOverrides.map((address) => ({ address, label: "Removed" })),
  ];

  return (
    <section aria-label={name} className="grid min-w-0 gap-2">
      <h3 className="text-sm font-medium">
        {name}{" "}
        <span className="font-normal text-muted-foreground tabular-nums">
          {[version, nextVersion].filter(Boolean).join(" → ")}
        </span>
      </h3>
      {problem && <CommandError message={`This version doesn’t work in your Chef. ${problem}`} />}
      {parts.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {parts.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {overrides.length > 0 && (
        <ul
          aria-label={`Parts of Chef ${name} changes`}
          className="divide-y rounded-lg border text-xs"
        >
          {overrides.map(({ address, label }) => (
            <li key={address} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 break-all">{address}</span>
              <Badge variant={label === "New" ? "secondary" : "outline"}>{label}</Badge>
            </li>
          ))}
        </ul>
      )}
      {parts.length + overrides.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Changes the same parts of Chef as the version you have.
        </p>
      )}
    </section>
  );
}

function UpdatePluginsDialog({
  pending: { sources, label },
  onClose,
}: {
  pending: PendingUpdate;
  onClose(): void;
}) {
  const [updates, setUpdates] = useState<Resource<ReadonlyArray<PluginUpdate>>>({
    status: "loading",
  });

  useEffect(() => {
    let open = true;

    desktop.pluginUpdates(sources).then(
      (value) => open && setUpdates({ status: "ready", value }),
      (cause: unknown) => open && setUpdates({ status: "error", message: userMessage(cause) }),
    );

    return () => {
      open = false;
    };
  }, [sources]);

  const broken = new Set(
    updates.status === "ready"
      ? updates.value.filter(({ problem }) => problem !== null).map(({ source }) => source)
      : [],
  );

  const accepted = sources.filter((source) => !broken.has(source));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Update {label}?</DialogTitle>
          <DialogDescription>
            What the new version changes in Chef, read from its files. Its code can also do more
            than this list shows.
          </DialogDescription>
        </DialogHeader>
        {updates.status === "loading" && (
          <p role="status" className="text-sm">
            <LoadingText>Looking at the new version…</LoadingText>
          </p>
        )}
        {updates.status === "error" && <CommandError message={updates.message} />}
        {updates.status === "ready" &&
          updates.value.map((update) => <UpdateChanges key={update.source} update={update} />)}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={updates.status !== "ready" || accepted.length === 0}
            onClick={() => {
              void updatePlugins(accepted, label);
              onClose();
            }}
          >
            Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const changesChef = (catalog: PiExtensionCatalog | undefined, sources: ReadonlyArray<string>) =>
  catalog?.plugins?.some((plugin) => sources.includes(plugin.source)) === true;

export function usePluginUpdate() {
  const [pending, setPending] = useState<PendingUpdate>();
  const catalog = ready(useMarketplaceStore((state) => state.plugins));

  return {
    start(sources: ReadonlyArray<string>, label: string) {
      if (changesChef(catalog, sources)) setPending({ sources, label });
      else void updatePlugins(sources, label);
    },
    dialog: pending && (
      <UpdatePluginsDialog pending={pending} onClose={() => setPending(undefined)} />
    ),
  };
}
