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
import { IconForward } from "@pixilui/icons/react/forward";
import { useState, type ReactNode } from "react";

export function CheckListView({
  label,
  checked,
  total,
  disabled,
  summary,
  notice,
  onCheckAll,
  children,
}: {
  label: string;
  checked: number;
  total: number;
  disabled: boolean;
  summary?: string;
  notice?: ReactNode;
  onCheckAll(on: boolean): void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const allChecked = total > 0 && checked === total;

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-center gap-2 pr-4">
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2 py-3 pl-4 text-left text-body weight-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          }
        >
          <IconForward aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{label}</span>
        </CollapsibleTrigger>
        <label className="flex shrink-0 items-center gap-2 text-body text-muted-foreground">
          <span>{summary ?? `${checked} of ${total} selected`}</span>
          {(summary === undefined || (open && total > 0)) && (
            <Checkbox
              aria-label={
                allChecked
                  ? `Deselect all ${label.toLowerCase()}`
                  : `Select all ${label.toLowerCase()}`
              }
              checked={allChecked}
              disabled={disabled}
              onCheckedChange={() => onCheckAll(!allChecked)}
            />
          )}
        </label>
      </div>
      <CollapsibleContent>
        {notice ?? (
          <ul aria-label={label} className="border-t">
            {children}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function CheckListItemView({
  id,
  label,
  description,
  badge,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  description?: string;
  badge?: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange(checked: boolean): void;
}) {
  return (
    <li className="px-4 py-3">
      <Field orientation="horizontal">
        <Checkbox
          id={id}
          checked={checked}
          disabled={disabled}
          aria-describedby={description ? `${id}-description` : undefined}
          onCheckedChange={(next) => onCheckedChange(next)}
        />
        <FieldContent>
          <FieldLabel htmlFor={id}>
            <span className="break-all">{label}</span>
            {badge && <Badge variant="outline">{badge}</Badge>}
          </FieldLabel>
          {description && (
            <FieldDescription id={`${id}-description`}>{description}</FieldDescription>
          )}
        </FieldContent>
      </Field>
    </li>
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
