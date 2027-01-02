import type { CredentialAudience } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { InlineSelectTrigger } from "@chef/ui/components/inline-select";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@chef/ui/components/input-group";
import { Select, SelectContent, SelectItem, SelectValue } from "@chef/ui/components/select";
import { Elevated } from "@chef/ui/fluid/elevated";
import { IconHide } from "@pixilui/icons/react/hide";
import { IconLock } from "@pixilui/icons/react/lock";
import { IconReveal } from "@pixilui/icons/react/reveal";
import type { FormEvent, ReactNode, Ref } from "react";

const audiences: ReadonlyArray<{ value: CredentialAudience; label: string }> = [
  { value: "agent", label: "this agent only" },
  { value: "all", label: "all agents" },
];

export function CredentialReasonView({ children }: { children: ReactNode }) {
  return (
    <p className="text-caption leading-5 break-words whitespace-pre-wrap text-muted-foreground">
      {children}
    </p>
  );
}

export function CredentialFieldView({
  id,
  errorId,
  label,
  saved,
  reason,
  value,
  visible,
  failed,
  busy,
  inputRef,
  onValueChange,
  onToggleVisible,
}: {
  id: string;
  errorId: string;
  label: string;
  saved: boolean;
  reason?: ReactNode;
  value: string;
  visible: boolean;
  failed: boolean;
  busy: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onValueChange(value: string): void;
  onToggleVisible(): void;
}) {
  const VisibilityIcon = visible ? IconHide : IconReveal;

  return (
    <div className="flex flex-col gap-1.5">
      <div>
        <label htmlFor={id} className="text-body leading-5 weight-semibold">
          {label}
        </label>
        {saved && (
          <span id={`${id}-saved`} className="text-caption text-muted-foreground">
            {" "}
            · Replaces the saved one
          </span>
        )}
        {reason}
      </div>
      <InputGroup size="compact">
        <InputGroupAddon>
          <IconLock aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          id={id}
          ref={inputRef}
          data-sound="off"
          type={visible ? "text" : "password"}
          value={value}
          disabled={busy}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={failed}
          aria-describedby={failed ? errorId : saved ? `${id}-saved` : undefined}
          onChange={(event) => onValueChange(event.target.value)}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            disabled={busy}
            aria-label={`${visible ? "Hide" : "Show"} ${label}`}
            onClick={onToggleVisible}
          >
            <VisibilityIcon aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

export function CredentialFormView({
  id,
  approvalId,
  label,
  reason,
  bare = false,
  audience,
  pending,
  error,
  onAudienceChange,
  onDeny,
  onSubmit,
  children,
}: {
  id: string;
  approvalId: string;
  label: string;
  reason?: ReactNode;
  bare?: boolean;
  audience: CredentialAudience;
  pending?: "allow" | "deny";
  error?: string;
  onAudienceChange(audience: CredentialAudience): void;
  onDeny(): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  children: ReactNode;
}) {
  const busy = pending !== undefined;

  const section = {
    id: `approval-${approvalId}`,
    tabIndex: -1,
    "aria-label": label,
    "aria-busy": busy,
  };

  const form = (
    <form noValidate autoComplete="off" onSubmit={onSubmit} className="flex flex-col gap-2">
      {reason}
      {children}
      {error !== undefined && (
        <p id={`${id}-error`} role="alert" className="text-caption leading-5 text-destructive">
          {error}
        </p>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption leading-5 text-muted-foreground">
          <span id={`${id}-audience`}>Available to</span>{" "}
          <Select
            items={audiences}
            value={audience}
            disabled={busy}
            onValueChange={(value) => {
              if (value !== null) onAudienceChange(value);
            }}
          >
            <InlineSelectTrigger aria-labelledby={`${id}-audience ${id}-audience-value`}>
              <SelectValue id={`${id}-audience-value`} />
            </InlineSelectTrigger>
            <SelectContent>
              {audiences.map(({ value, label }) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </p>
        <div className="ml-auto flex gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={pending === "deny"}
            disabled={busy}
            onClick={onDeny}
          >
            Deny
          </Button>
          <Button type="submit" size="sm" loading={pending === "allow"} disabled={busy}>
            Save
          </Button>
        </div>
      </footer>
    </form>
  );

  return bare ? (
    <section {...section} className="outline-none">
      {form}
    </section>
  ) : (
    <Elevated
      offset={2}
      render={<section {...section} />}
      className="rounded-container p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {form}
    </Elevated>
  );
}
