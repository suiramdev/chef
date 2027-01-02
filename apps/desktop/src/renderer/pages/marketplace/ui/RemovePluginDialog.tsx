import { packageName } from "@chef/client-runtime/plugin-package-name";
import type { InstalledPlugin, PluginPackage } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { useMarketplaceStore } from "../model/store";
import { RemovePluginDialogView } from "./RemovePluginDialogView";

export function RemovePluginDialog({
  pkg,
  plugin,
  onClose,
}: {
  pkg: PluginPackage;
  plugin: InstalledPlugin | null;
  onClose(): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const name = packageName(pkg.source);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      await useMarketplaceStore.getState().changePlugins(() =>
        desktop.changePluginPackages({
          type: "remove-plugin-package",
          source: pkg.source,
          deleteData,
        }),
      );

      toast.success(`Removed ${name}`);
      onClose();
    } catch (cause) {
      setError(userMessage(cause));
      setPending(false);
    }
  };

  return (
    <RemovePluginDialogView
      name={name}
      description={[
        plugin?.enabled && "Its changes to Chef go away.",
        pkg.local
          ? "Chef stops loading this folder; nothing in it is deleted."
          : "Chef deletes the package from its folder.",
      ]
        .filter(Boolean)
        .join(" ")}
      hasData={Boolean(plugin?.hasData || plugin?.daemon)}
      deleteData={deleteData}
      onDeleteDataChange={setDeleteData}
      pending={pending}
      error={error}
      onClose={onClose}
      onRemove={() => void confirm()}
    />
  );
}
