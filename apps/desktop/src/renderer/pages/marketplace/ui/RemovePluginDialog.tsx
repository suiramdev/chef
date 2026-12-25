import { listNames } from "@chef/client-runtime/marketplace-entries";
import { packageName } from "@chef/client-runtime/pi-package-name";
import type { PiExtensionEntry, PiPackage } from "@chef/domain";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { useMarketplaceStore } from "../model/store";

export function RemovePluginDialog({
  pkg,
  extensions,
  changesInterface,
  onClose,
}: {
  pkg: PiPackage;
  changesInterface: boolean;
  extensions: ReadonlyArray<PiExtensionEntry>;
  onClose(): void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = packageName(pkg.source);
  const names = extensions.map((extension) => extension.name);

  const confirm = async () => {
    setPending(true);
    setError(null);

    try {
      await useMarketplaceStore
        .getState()
        .changePlugins(() =>
          desktop.changePiPackages({ type: "remove-pi-package", source: pkg.source }),
        );

      toast.success(`Removed ${name}`);
      onClose();
    } catch (cause) {
      setError(userMessage(cause));
      setPending(false);
    }
  };

  return (
    <AlertDialog open onOpenChange={(next) => !pending && !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {[
              changesInterface && "Its changes to Chef’s interface go away.",
              names.length > 0 &&
                `Its ${names.length === 1 ? "extension" : `${names.length} extensions`}, ${listNames(names)}, stop loading. Open conversations that use them reload.`,
              pkg.local
                ? "Chef stops loading this folder; nothing in it is deleted."
                : "Chef deletes the package from its Pi folder.",
            ]
              .filter(Boolean)
              .join(" ")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => void confirm()}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
