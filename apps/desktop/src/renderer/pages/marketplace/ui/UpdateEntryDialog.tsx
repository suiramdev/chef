import { listNames } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceKind } from "@chef/domain";
import { useState } from "react";

import { updateEntry } from "../model/actions";
import { InstructionsComparison, UpdateEntryDialogView } from "./UpdateEntryDialogView";

export type PendingUpdate = {
  readonly kind: MarketplaceKind;
  readonly slug: string;
  readonly name: string;
  readonly version: string;
  readonly edited: ReadonlyArray<string>;
  readonly instructions?: { readonly yours: string; readonly latest: string };
};

const some = (names: ReadonlyArray<string>) =>
  names.length > 3
    ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
    : listNames(names);

export function UpdateEntryDialog({ update, onClose }: { update: PendingUpdate; onClose(): void }) {
  const agent = update.kind === "agent";

  return (
    <UpdateEntryDialogView
      agent={agent}
      name={update.name}
      version={update.version}
      edited={agent ? listNames(update.edited) : some(update.edited)}
      onClose={onClose}
      onUpdate={(edits) => {
        void updateEntry(update.kind, update.slug, update.name, edits);
        onClose();
      }}
    >
      {update.instructions && (
        <InstructionsComparison
          version={update.version}
          yours={update.instructions.yours}
          latest={update.instructions.latest}
        />
      )}
    </UpdateEntryDialogView>
  );
}

export function useEntryUpdate() {
  const [pending, setPending] = useState<PendingUpdate>();

  return {
    start(update: PendingUpdate) {
      if (update.edited.length > 0) setPending(update);
      else void updateEntry(update.kind, update.slug, update.name, "replace");
    },
    dialog: pending && <UpdateEntryDialog update={pending} onClose={() => setPending(undefined)} />,
  };
}
