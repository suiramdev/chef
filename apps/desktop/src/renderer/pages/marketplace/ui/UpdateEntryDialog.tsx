import { listNames } from "@chef/client-runtime/marketplace-entries";
import type { MarketplaceKind } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@chef/ui/components/field";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { useId, useState } from "react";

import { updateEntry } from "../model/actions";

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
  const id = useId();
  const [edits, setEdits] = useState<"keep" | "replace">("keep");
  const agent = update.kind === "agent";

  const choices = agent
    ? ([
        ["keep", "Keep my changes", "Updates everything else, and adds any skill it now needs."],
        ["replace", "Use the new version", "Replaces your text. You can’t undo this."],
      ] as const)
    : ([
        [
          "keep",
          "Keep a copy of mine",
          "Saves your version as a skill ending in -edited, then updates.",
        ],
        ["replace", "Replace mine", "Your changes are deleted."],
      ] as const);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Update {update.name} to {update.version}?
          </DialogTitle>
          <DialogDescription>
            {agent
              ? `You changed its ${listNames(update.edited)}.`
              : `You changed ${some(update.edited)}.`}
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          aria-label="What to do with your changes"
          value={edits}
          onValueChange={(next: "keep" | "replace") => setEdits(next)}
        >
          {choices.map(([value, title, description]) => (
            <FieldLabel key={value} htmlFor={`${id}-${value}`}>
              <Field orientation="horizontal">
                <RadioGroupItem value={value} id={`${id}-${value}`} />
                <FieldContent>
                  <FieldTitle>{title}</FieldTitle>
                  <FieldDescription>{description}</FieldDescription>
                </FieldContent>
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
        {update.instructions && (
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            {(
              [
                ["Your instructions", update.instructions.yours],
                [`Instructions in ${update.version}`, update.instructions.latest],
              ] as const
            ).map(([label, text]) => (
              <section key={label} aria-label={label} className="min-w-0">
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">{label}</h3>
                <p
                  tabIndex={0}
                  className="h-40 overflow-y-auto rounded-md border bg-muted/50 p-2 text-xs whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {text}
                </p>
              </section>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              void updateEntry(update.kind, update.slug, update.name, edits);
              onClose();
            }}
          >
            Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
