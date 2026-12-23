import { IconChevronRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRight";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Checkbox } from "@chef/ui/components/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@chef/ui/components/field";
import { useId, useState, type ReactNode } from "react";

import type { Choices } from "../model/choices";

export function CheckList({
  label,
  choices,
  disabled,
  summary,
  children,
}: {
  label: string;
  choices: Choices;
  disabled: boolean;
  summary?: string;
  children?: ReactNode;
}) {
  const { items, picked } = choices;
  const id = useId();
  const [open, setOpen] = useState(false);
  const count = items.filter((item) => picked.includes(item.key)).length;
  const allChecked = items.length > 0 && count === items.length;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-2 pr-4">
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 py-3 pl-4 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          }
        >
          <IconChevronRight
            aria-hidden="true"
            className={`size-4 shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
          />
          <span className="min-w-0 flex-1">{label}</span>
        </CollapsibleTrigger>
        <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
          <span>{summary ?? `${count} of ${items.length} selected`}</span>
          {(summary === undefined || (open && items.length > 0)) && (
            <Checkbox
              aria-label={
                allChecked
                  ? `Deselect all ${label.toLowerCase()}`
                  : `Select all ${label.toLowerCase()}`
              }
              checked={allChecked}
              disabled={disabled}
              onCheckedChange={() => choices.pickAll(!allChecked)}
            />
          )}
        </label>
      </div>
      <CollapsibleContent>
        {children ?? (
          <ul aria-label={label} className="border-t">
            {items.map((item, index) => (
              <li key={item.key} className="px-4 py-3">
                <Field orientation="horizontal">
                  <Checkbox
                    id={`${id}-${index}`}
                    checked={picked.includes(item.key)}
                    disabled={disabled}
                    aria-describedby={item.description ? `${id}-${index}-description` : undefined}
                    onCheckedChange={(next) => choices.pick(item.key, next)}
                  />
                  <FieldContent>
                    <FieldLabel htmlFor={`${id}-${index}`}>
                      <span className="break-all">{item.label}</span>
                      {item.badge && <Badge variant="outline">{item.badge}</Badge>}
                    </FieldLabel>
                    {item.description && (
                      <FieldDescription id={`${id}-${index}-description`}>
                        {item.description}
                      </FieldDescription>
                    )}
                  </FieldContent>
                </Field>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SkillsError({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Alert variant="destructive">
      <AlertTitle>Couldn’t load skills</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <AlertAction>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
