import { plural } from "@chef/client-runtime/plural";
import { Button } from "@chef/ui/components/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@chef/ui/components/combobox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { useId, type ReactNode } from "react";

import { ProviderMark } from "../../../shared/ui/provider-logo";

function ConnectOption({ value, label, help }: { value: string; label: string; help: string }) {
  const id = useId();

  return (
    <div className="flex items-start gap-3 rounded-control border p-3">
      <RadioGroupItem id={id} value={value} aria-describedby={`${id}-help`} />
      <Label htmlFor={id} className="flex-1">
        <span>
          {label}
          <span
            id={`${id}-help`}
            className="mt-1 block text-caption font-normal text-muted-foreground"
          >
            {help}
          </span>
        </span>
      </Label>
    </div>
  );
}

export function AddAccountDialogView({
  title,
  description,
  showForm,
  providerIds,
  providerId,
  providerName,
  providerLabel,
  existing,
  name,
  fallbackName,
  oauthLabel,
  method,
  failure,
  starting,
  switchAccounts,
  login,
  onProviderChange,
  onNameChange,
  onMethodChange,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  showForm: boolean;
  providerIds: ReadonlyArray<string>;
  providerId: string | null;
  providerName: string | null;
  providerLabel(providerId: string): string;
  existing: number;
  name: string;
  fallbackName: string;
  oauthLabel: string | null;
  method: "oauth" | "api_key";
  failure: string | undefined;
  starting: boolean;
  switchAccounts: boolean;
  login?: ReactNode;
  onProviderChange(providerId: string | null): void;
  onNameChange(name: string): void;
  onMethodChange(method: "oauth" | "api_key"): void;
  onSubmit(): void;
  onClose(): void;
}) {
  const id = useId();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {showForm && (
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${id}-provider`}>Agent</FieldLabel>
                <Combobox
                  items={providerIds}
                  value={providerId}
                  onValueChange={onProviderChange}
                  itemToStringLabel={providerLabel}
                >
                  <ComboboxInput
                    id={`${id}-provider`}
                    placeholder="Search agents"
                    autoComplete="off"
                  />
                  <ComboboxContent>
                    <ComboboxEmpty>
                      {providerIds.length === 0
                        ? "Install a coding agent first, such as Claude Code."
                        : "No agents found."}
                    </ComboboxEmpty>
                    <ComboboxList>
                      {(item: string) => (
                        <ComboboxItem key={item} value={item}>
                          <ProviderMark providerId={item} name={providerLabel(item)} />
                          {providerLabel(item)}
                        </ComboboxItem>
                      )}
                    </ComboboxList>
                  </ComboboxContent>
                </Combobox>
                {providerName !== null && existing > 0 && (
                  <FieldDescription>
                    You already have {plural(existing, `${providerName} account`)}. This one goes
                    last in the order.
                  </FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
                <Input
                  id={`${id}-name`}
                  autoComplete="off"
                  maxLength={64}
                  placeholder={fallbackName}
                  value={name}
                  onChange={(event) => onNameChange(event.target.value)}
                />
                <FieldDescription>It tells this account apart from the others.</FieldDescription>
              </Field>
              {oauthLabel !== null && (
                <Field>
                  <FieldLabel id={`${id}-method`}>How to connect</FieldLabel>
                  <RadioGroup
                    aria-labelledby={`${id}-method`}
                    value={method}
                    onValueChange={(next) =>
                      onMethodChange(next === "api_key" ? "api_key" : "oauth")
                    }
                  >
                    <ConnectOption
                      value="oauth"
                      label={oauthLabel}
                      help="Uses the plan you already pay for."
                    />
                    <ConnectOption
                      value="api_key"
                      label="Use an API key"
                      help="Billed per use by the company that issued the key."
                    />
                  </RadioGroup>
                </Field>
              )}
            </FieldGroup>
          )}
          {failure && (
            <p role="alert" className="text-body text-destructive">
              {failure}
            </p>
          )}
          {!login && (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={providerId === null} loading={starting}>
                {failure ? "Try again" : "Continue"}
              </Button>
            </DialogFooter>
          )}
        </form>
        {login && (
          <div className="flex flex-col gap-3">
            {switchAccounts && (
              <p className="text-body text-muted-foreground">
                Your browser may still be signed in to another {providerName} account. Switch
                accounts there before you approve.
              </p>
            )}
            {login}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
