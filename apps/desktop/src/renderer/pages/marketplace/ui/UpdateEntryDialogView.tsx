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
import { useId, useState, type ReactNode } from "react";

type Edits = "keep" | "replace";

const agentChoices = [
  ["keep", "Keep my changes", "Updates everything else, and adds any skill it now needs."],
  ["replace", "Use the new version", "Replaces your text. You can’t undo this."],
] as const;

const skillChoices = [
  ["keep", "Keep a copy of mine", "Saves your version as a skill ending in -edited, then updates."],
  ["replace", "Replace mine", "Your changes are deleted."],
] as const;

export function UpdateEntryDialogView({
  agent,
  name,
  version,
  edited,
  onClose,
  onUpdate,
  children,
}: {
  agent: boolean;
  name: string;
  version: string;
  edited: string;
  onClose(): void;
  onUpdate(edits: Edits): void;
  children?: ReactNode;
}) {
  const id = useId();
  const [edits, setEdits] = useState<Edits>("keep");
  const choices = agent ? agentChoices : skillChoices;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Update {name} to {version}?
          </DialogTitle>
          <DialogDescription>
            {agent ? `You changed its ${edited}.` : `You changed ${edited}.`}
          </DialogDescription>
        </DialogHeader>
        <RadioGroup
          aria-label="What to do with your changes"
          value={edits}
          onValueChange={(next: Edits) => setEdits(next)}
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
        {children}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={() => onUpdate(edits)}>
            Update
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function InstructionsComparison({
  version,
  yours,
  latest,
}: {
  version: string;
  yours: string;
  latest: string;
}) {
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {(
        [
          ["Your instructions", yours],
          [`Instructions in ${version}`, latest],
        ] as const
      ).map(([label, text]) => (
        <section key={label} aria-label={label} className="min-w-0">
          <h3 className="mb-1 text-caption weight-semibold text-muted-foreground">{label}</h3>
          <p
            tabIndex={0}
            className="h-40 overflow-y-auto rounded-control border bg-muted/50 p-2 text-caption whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-ring"
          >
            {text}
          </p>
        </section>
      ))}
    </div>
  );
}
