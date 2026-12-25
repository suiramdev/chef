import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";

import { TitleDescriptionForm } from "../../../shared/ui/title-description-form";
import { useItem } from "./item-context";
import { itemNoun } from "./item-parts";

export function EditItemDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { detail, act, announce } = useItem();
  const noun = itemNoun(detail);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{`Edit ${noun} ${forgeItemReference(detail)}`}</DialogTitle>
          <DialogDescription>
            {`Changes are saved to ${forgeCopy(detail.provider).theName}.`}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <TitleDescriptionForm
            label={`Edit ${noun}`}
            submitLabel="Save changes"
            busyLabel="Saving…"
            initialTitle={detail.title}
            initialBody={detail.body}
            onCancel={() => onOpenChange(false)}
            onSubmit={async ({ title, body }) => {
              await act({ type: "edit", title, body });
              announce("Changes saved.");
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
