import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference } from "@chef/client-runtime/forge-item-id";

import { TitleDescriptionForm } from "../../../shared/ui/title-description-form";
import { EditItemDialogView } from "./EditItemDialogView";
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
    <EditItemDialogView
      open={open}
      noun={noun}
      reference={forgeItemReference(detail)}
      forgeName={forgeCopy(detail.provider).theName}
      onOpenChange={onOpenChange}
    >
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
    </EditItemDialogView>
  );
}
