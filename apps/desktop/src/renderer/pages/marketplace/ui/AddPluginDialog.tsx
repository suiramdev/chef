import { packageName } from "@chef/client-runtime/plugin-package-name";
import { isPluginPackageSource } from "@chef/domain";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { useMarketplaceStore } from "../model/store";
import { AddPluginDialogView } from "./AddPluginDialogView";

export function AddPluginDialog({ onClose }: { onClose(): void }) {
  const [pending, setPending] = useState(false);
  const [source, setSource] = useState("");
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<string>();
  const trimmed = source.trim();

  async function submit() {
    if (pending) return;

    if (!isPluginPackageSource(trimmed)) {
      setInvalid("Enter npm:name, an npmjs.com or Git link, or the full path to a folder.");

      return;
    }

    setPending(true);
    setInvalid(undefined);
    setError(undefined);

    try {
      await useMarketplaceStore
        .getState()
        .changePlugins(() =>
          desktop.changePluginPackages({ type: "install-plugin-package", source: trimmed }),
        );

      setPending(false);
      onClose();
      toast.success(`Installed ${packageName(trimmed)}`);
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);
    }
  }

  return (
    <AddPluginDialogView
      source={source}
      invalid={invalid}
      error={error}
      pending={pending}
      onSourceChange={(next) => {
        setSource(next);
        setInvalid(undefined);
      }}
      onSubmit={() => void submit()}
      onClose={onClose}
    />
  );
}
