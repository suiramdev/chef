import type { PackagePart, PiExtensionCatalog, PluginUpdate } from "@chef/domain";
import { useEffect, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { updatePlugins } from "../model/actions";
import { ready, type Resource, useMarketplaceStore } from "../model/store";
import {
  OverrideChange,
  PartChange,
  PluginUpdateChanges,
  UpdatePluginsDialogView,
} from "./UpdatePluginsDialogView";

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
    ...update.addedOverrides.map((address) => ({ address, change: "New" as const })),
    ...update.removedOverrides.map((address) => ({ address, change: "Removed" as const })),
  ];

  return (
    <PluginUpdateChanges
      name={name}
      versions={[version, nextVersion].filter(Boolean).join(" → ")}
      problem={problem}
      parts={parts.length > 0 && parts.map((text) => <PartChange key={text}>{text}</PartChange>)}
      overrides={
        overrides.length > 0 &&
        overrides.map(({ address, change }) => (
          <OverrideChange key={address} address={address} change={change} />
        ))
      }
    />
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
    <UpdatePluginsDialogView
      label={label}
      loading={updates.status === "loading"}
      error={updates.status === "error" ? updates.message : undefined}
      updatable={updates.status === "ready" && accepted.length > 0}
      onClose={onClose}
      onUpdate={() => {
        void updatePlugins(accepted, label);
        onClose();
      }}
    >
      {updates.status === "ready" &&
        updates.value.map((update) => <UpdateChanges key={update.source} update={update} />)}
    </UpdatePluginsDialogView>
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
