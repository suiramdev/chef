import { listNames } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceKind } from "@chef/domain";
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
import { Checkbox } from "@chef/ui/components/checkbox";
import { Field, FieldLabel } from "@chef/ui/components/field";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { useMarketplaceStore } from "../model/store";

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
  const id = useId();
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
    <AlertDialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {name}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {unused.length > 0 && (
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-skills`}
              checked={alsoRemove}
              disabled={pending}
              onCheckedChange={setAlsoRemove}
            />
            <FieldLabel htmlFor={`${id}-skills`}>Also remove {listNames(unused)}</FieldLabel>
          </Field>
        )}
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => void remove()}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
