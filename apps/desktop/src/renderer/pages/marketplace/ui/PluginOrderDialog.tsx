import type { InstalledPlugin } from "@chef/domain";
import { useState } from "react";

import { orderPlugins } from "../model/actions";
import { PluginOrderDialogView } from "./PluginOrderDialogView";

export function PluginOrderDialog({
  plugins,
  onClose,
}: {
  plugins: ReadonlyArray<InstalledPlugin>;
  onClose(): void;
}) {
  const [ids, setIds] = useState<ReadonlyArray<string>>(() => plugins.map(({ id }) => id));
  const nameOf = (id: string) => plugins.find((plugin) => plugin.id === id)?.name ?? id;

  return (
    <PluginOrderDialogView
      ids={ids}
      nameOf={nameOf}
      onReorder={setIds}
      onClose={onClose}
      onSave={() => {
        onClose();
        void orderPlugins(ids);
      }}
    />
  );
}
