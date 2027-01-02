import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@chef/ui/components/combobox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@chef/ui/components/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconHide } from "@pixilui/icons/react/hide";
import { IconReveal } from "@pixilui/icons/react/reveal";
import { type ReactNode, type Ref, useId, useState } from "react";

import { CommandError } from "../../../shared/ui/command-error";

export function CredentialDialogView({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={false}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function EveryAgentIcon() {
  return (
    <span className="grid size-5 shrink-0 place-items-center">
      <IconAgent aria-hidden="true" className="size-4" />
    </span>
  );
}

export function NoAgentIcon() {
  return <span aria-hidden="true" className="size-5 shrink-0" />;
}

export function CredentialForm({
  editing,
  label,
  labelLimit,
  name,
  value,
  replacedLabel,
  places,
  placeName,
  place,
  holders,
  holderName,
  holderIcon,
  chosenHolders,
  pending,
  labelProblem,
  nameProblem,
  valueProblem,
  holdersProblem,
  problem,
  labelRef,
  nameRef,
  valueRef,
  holdersRef,
  onLabelChange,
  onNameChange,
  onValueChange,
  onPlaceChange,
  onHoldersChange,
  onSubmit,
}: {
  editing: boolean;
  label: string;
  labelLimit: number;
  name: string;
  value: string;
  replacedLabel: string | null;
  places: ReadonlyArray<string>;
  placeName(place: string): string;
  place: string;
  holders: ReadonlyArray<string>;
  holderName(holder: string): string;
  holderIcon(holder: string): ReactNode;
  chosenHolders: ReadonlyArray<string>;
  pending: boolean;
  labelProblem: string | null;
  nameProblem: string | null;
  valueProblem: string | null;
  holdersProblem: string | null;
  problem: string | null;
  labelRef?: Ref<HTMLInputElement>;
  nameRef?: Ref<HTMLInputElement>;
  valueRef?: Ref<HTMLInputElement>;
  holdersRef?: Ref<HTMLButtonElement>;
  onLabelChange(label: string): void;
  onNameChange(name: string): void;
  onValueChange(value: string): void;
  onPlaceChange(place: string): void;
  onHoldersChange(holders: ReadonlyArray<string>): void;
  onSubmit(): void;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const VisibilityIcon = shown ? IconHide : IconReveal;

  return (
    <form
      className="contents"
      noValidate
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{editing ? "Edit credential" : "Add a credential"}</DialogTitle>
        <DialogDescription>
          Agents use it by name in their commands and don't see the value.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={labelProblem ? true : undefined}>
          <FieldLabel htmlFor={`${id}-label`}>Label</FieldLabel>
          <Input
            id={`${id}-label`}
            ref={labelRef}
            autoFocus
            autoComplete="off"
            maxLength={labelLimit}
            placeholder="Stripe API key"
            aria-invalid={labelProblem !== null}
            aria-describedby={labelProblem ? `${id}-label-error` : undefined}
            value={label}
            disabled={pending}
            onChange={(event) => {
              onLabelChange(event.target.value);
            }}
          />
          {labelProblem && <FieldError id={`${id}-label-error`}>{labelProblem}</FieldError>}
        </Field>
        <Field data-invalid={nameProblem ? true : undefined}>
          <FieldLabel htmlFor={`${id}-name`}>Variable name</FieldLabel>
          <Input
            id={`${id}-name`}
            ref={nameRef}
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            placeholder="STRIPE_API_KEY"
            aria-invalid={nameProblem !== null}
            aria-describedby={`${id}-name-help`}
            value={name}
            disabled={pending}
            onChange={(event) => {
              onNameChange(event.target.value.toUpperCase());
            }}
          />
          {nameProblem ? (
            <FieldError id={`${id}-name-help`}>{nameProblem}</FieldError>
          ) : (
            <FieldDescription id={`${id}-name-help`}>
              {replacedLabel !== null
                ? `Replaces the saved ${replacedLabel}${chosenHolders.includes("all") ? "" : " for the agents you chose"}.`
                : "The environment variable agents use in commands."}
            </FieldDescription>
          )}
        </Field>
        <Field data-invalid={valueProblem ? true : undefined}>
          <FieldLabel htmlFor={`${id}-value`}>Value</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id={`${id}-value`}
              ref={valueRef}
              data-sound="off"
              type={shown ? "text" : "password"}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={valueProblem !== null}
              aria-describedby={
                valueProblem ? `${id}-value-error` : editing ? `${id}-value-help` : undefined
              }
              value={value}
              disabled={pending}
              onChange={(event) => {
                onValueChange(event.target.value);
              }}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                disabled={pending}
                aria-label={shown ? "Hide the value" : "Show the value"}
                onClick={() => setShown(!shown)}
              >
                <VisibilityIcon aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {valueProblem ? (
            <FieldError id={`${id}-value-error`}>{valueProblem}</FieldError>
          ) : (
            editing && (
              <FieldDescription id={`${id}-value-help`}>
                Leave it empty to keep the saved value.
              </FieldDescription>
            )
          )}
        </Field>
        {!editing && places.length > 1 && (
          <Field>
            <FieldLabel htmlFor={`${id}-machine`}>Save on</FieldLabel>
            <Select
              items={places.map((item) => ({ value: item, label: placeName(item) }))}
              value={place}
              disabled={pending}
              onValueChange={(next) => {
                if (next !== null) onPlaceChange(next);
              }}
            >
              <SelectTrigger id={`${id}-machine`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {places.map((item) => (
                  <SelectItem key={item} value={item}>
                    {placeName(item)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field data-invalid={holdersProblem ? true : undefined}>
          <FieldLabel id={`${id}-holders-label`} htmlFor={`${id}-holders`}>
            Available to
          </FieldLabel>
          <Combobox
            multiple
            items={holders}
            itemToStringLabel={holderName}
            value={[...chosenHolders]}
            disabled={pending}
            onValueChange={(next: string[]) => {
              const all = next.includes("all") && !chosenHolders.includes("all");
              onHoldersChange(all ? ["all"] : next.filter((holder) => holder !== "all"));
            }}
          >
            <ComboboxTrigger
              render={<Button variant="outline" className="w-full" />}
              id={`${id}-holders`}
              ref={holdersRef}
              aria-labelledby={`${id}-holders-label ${id}-holders`}
              aria-invalid={holdersProblem !== null}
              aria-describedby={holdersProblem ? `${id}-holders-error` : undefined}
            >
              <span className="min-w-0 flex-1 truncate text-left">
                {chosenHolders.length === 0
                  ? "Choose agents"
                  : holders
                      .flatMap((holder) =>
                        chosenHolders.includes(holder) ? [holderName(holder)] : [],
                      )
                      .join(", ")}
              </span>
            </ComboboxTrigger>
            <ComboboxContent>
              <ComboboxInput
                showTrigger={false}
                placeholder="Search agents"
                aria-label="Search agents"
              />
              <ComboboxEmpty>No agents match.</ComboboxEmpty>
              <ComboboxList>
                {(item: string) => (
                  <ComboboxItem key={item} value={item}>
                    {holderIcon(item)}
                    <span className="truncate">{holderName(item)}</span>
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
          {holdersProblem && <FieldError id={`${id}-holders-error`}>{holdersProblem}</FieldError>}
        </Field>
      </FieldGroup>
      {problem !== null && <CommandError message={problem} />}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
          Cancel
        </DialogClose>
        <Button type="submit" loading={pending}>
          {editing ? "Save" : replacedLabel !== null ? "Replace" : "Add"}
        </Button>
      </DialogFooter>
    </form>
  );
}
