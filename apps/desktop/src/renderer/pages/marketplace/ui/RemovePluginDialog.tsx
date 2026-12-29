import { listNames } from "@chef/client-runtime/marketplace-entries";
import { packageName } from "@chef/client-runtime/pi-package-name";
import type { InstalledPlugin, PiExtensionEntry, PiPackage } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { useMarketplaceStore } from "../model/store";
import { RemovePluginDialogView } from "./RemovePluginDialogView";

export function RemovePluginDialog({
  pkg,
  extensions,
  plugin,
  onClose,
}: {
  pkg: PiPackage;
  plugin: InstalledPlugin | null;
  extensions: ReadonlyArray<PiExtensionEntry>;
  onClose(): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const name = packageName(pkg.source);
  const names = extensions.map((extension) => extension.name);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      await useMarketplaceStore
        .getState()
        .changePlugins(() =>
          desktop.changePiPackages({ type: "remove-pi-package", source: pkg.source, deleteData }),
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
        names.length > 0 &&
          `Its ${names.length === 1 ? "extension" : `${names.length} extensions`}, ${listNames(names)}, stop loading. Open conversations that use them reload.`,
        pkg.local
          ? "Chef stops loading this folder; nothing in it is deleted."
          : "Chef deletes the package from its Pi folder.",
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
