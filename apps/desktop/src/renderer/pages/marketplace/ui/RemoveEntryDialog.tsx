import { listNames } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceKind } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { useMarketplaceStore } from "../model/store";
import { RemoveEntryDialogView } from "./RemoveEntryDialogView";

export function RemoveEntryDialog({
  kind,
  slug,
  name,
  description,
  unused,
  onClose,
  onRemoved,
}: {
  kind: MarketplaceKind;
  slug: string;
  name: string;
  description: string;
  unused: ReadonlyArray<string>;
  onClose(): void;
  onRemoved?(): void;
}) {
  const [alsoRemove, setAlsoRemove] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function remove() {
    setPending(true);
    setError(undefined);

    try {
      await useMarketplaceStore.getState().change({
        type: "remove-marketplace-entry",
        kind,
        slug,
        alsoRemove: alsoRemove ? unused : [],
      });
    } catch (cause) {
      setError(userMessage(cause));
      setPending(false);

      return;
    }

    onClose();
    toast.success(`Removed ${name}`);
    onRemoved?.();
  }

  return (
    <RemoveEntryDialogView
      name={name}
      description={description}
      skills={unused.length > 0 ? listNames(unused) : undefined}
      alsoRemove={alsoRemove}
      onAlsoRemoveChange={setAlsoRemove}
      pending={pending}
      error={error}
      onClose={onClose}
      onRemove={() => void remove()}
    />
  );
}
