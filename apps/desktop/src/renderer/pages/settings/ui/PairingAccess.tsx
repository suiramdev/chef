import type { CommandScope } from "@chef/protocol";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { useId, useState } from "react";

import {
  accessDescription,
  accessKey,
  accessPresets,
  scopeOptions,
  toggleScope,
} from "../model/devices";

const customize = "customize";

function Choice({ label, description }: { label: string; description: string }) {
  return (
    <span className="flex min-w-0 flex-col py-1.5 whitespace-normal">
      <span className="text-foreground">{label}</span>
      <span className="text-caption text-muted-foreground">{description}</span>
    </span>
  );
}

export function AccessSelect({
  scopes,
  here,
  onChoose,
  onCustomize,
}: {
  scopes: ReadonlyArray<CommandScope>;
  here: string;
  onChoose(scopes: ReadonlyArray<CommandScope>): void;
  onCustomize(): void;
}) {
  const id = useId();
  const key = accessKey(scopes);
  const label = accessPresets.find((preset) => preset.key === key)?.label ?? "Custom";

  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className="text-body weight-semibold">
        This device can
      </span>
      <Select<string>
        value={key}
        onValueChange={(value) => {
          if (value === customize) {
            onCustomize();

            return;
          }

          const preset = accessPresets.find((entry) => entry.key === value);

          if (preset) onChoose(preset.scopes);
        }}
      >
        <SelectTrigger aria-labelledby={id} className="w-full">
          <SelectValue>{label}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {accessPresets.map((preset) => (
            <SelectItem key={preset.key} value={preset.key} label={preset.label} className="h-auto">
              <Choice label={preset.label} description={accessDescription(preset.key, here)} />
            </SelectItem>
          ))}
          <SelectItem value={customize} label="Custom" className="h-auto">
            <Choice label="Custom…" description="Choose each permission." />
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

export function CustomAccess({
  initial,
  here,
  onBack,
  onUse,
}: {
  initial: ReadonlyArray<CommandScope>;
  here: string;
  onBack(): void;
  onUse(scopes: ReadonlyArray<CommandScope>): void;
}) {
  const id = useId();
  const [scopes, setScopes] = useState(initial);

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        onUse(scopes);
      }}
    >
      <DialogHeader>
        <DialogTitle>Custom access</DialogTitle>
        <DialogDescription>Choose what this device can do on {here}.</DialogDescription>
      </DialogHeader>
      <fieldset className="divide-y rounded-control border">
        <legend className="sr-only">Access</legend>
        {scopeOptions(here).map((option) => (
          <label
            key={option.scope}
            htmlFor={`${id}-${option.scope}`}
            className="flex items-start gap-3 px-3 py-2.5"
          >
            <Checkbox
              id={`${id}-${option.scope}`}
              className="mt-0.5"
              checked={scopes.includes(option.scope)}
              disabled={option.locked}
              aria-describedby={`${id}-${option.scope}-help`}
              onCheckedChange={(checked) =>
                setScopes((current) => toggleScope(current, option.scope, checked))
              }
            />
            <span className="min-w-0 flex-1">
              <span className="text-body weight-semibold">{option.label}</span>
              <span
                id={`${id}-${option.scope}-help`}
                className="mt-0.5 block text-caption text-muted-foreground"
              >
                {option.description}
              </span>
            </span>
            {option.locked && <span className="text-caption text-muted-foreground">Always</span>}
          </label>
        ))}
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="submit">Use this access</Button>
      </DialogFooter>
    </form>
  );
}
