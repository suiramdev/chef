import { Button } from "@chef/ui/components/button";
import { Input } from "@chef/ui/components/input";
import { InputCopy } from "@chef/ui/components/input-copy";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { useId, type ReactNode, type Ref } from "react";

import { playSound } from "../../../shared/lib/sound";

export function CancelSignIn({
  autoFocus,
  busy,
  cancelling,
  onCancel,
}: {
  autoFocus: boolean;
  busy: boolean;
  cancelling: boolean;
  onCancel(): void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      autoFocus={autoFocus}
      disabled={busy}
      loading={cancelling}
      className="self-start"
      onClick={onCancel}
    >
      Cancel sign-in
    </Button>
  );
}

export function ProviderLoginLink({ url, label }: { url: string; label: string | null }) {
  return (
    <Button
      variant="link"
      size="sm"
      nativeButton={false}
      render={<a href={url} target="_blank" rel="noreferrer" />}
    >
      {label ?? url}
    </Button>
  );
}

export function ProviderLoginView({
  ref,
  prompt,
  waiting,
  url,
  instructions,
  userCode,
  verificationUrl,
  progress,
  links,
  error,
  busy,
  cancel,
  onRetry,
}: {
  ref?: Ref<HTMLDivElement>;
  prompt?: ReactNode;
  waiting: string | null;
  url: string | null;
  instructions: string | null;
  userCode: string | null;
  verificationUrl: string | null;
  progress: string | null;
  links?: ReactNode;
  error: string | undefined;
  busy: boolean;
  cancel: ReactNode;
  onRetry(): void;
}) {
  const connecting = !prompt && waiting !== null;

  return (
    <div ref={ref} className="flex flex-col gap-3 rounded-control border p-3">
      {prompt}
      <p role="status" className={connecting ? "text-body" : "sr-only"}>
        {connecting && <LoadingText>{waiting}</LoadingText>}
      </p>
      {url && (
        <div className="flex flex-col gap-1">
          <Button
            variant="outline"
            size="sm"
            nativeButton={false}
            className="self-start"
            render={<a href={url} target="_blank" rel="noreferrer" />}
          >
            Open sign-in page
            <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
          </Button>
          {instructions && <p className="text-caption text-muted-foreground">{instructions}</p>}
        </div>
      )}
      {userCode !== null && verificationUrl !== null && (
        <div className="flex flex-col gap-2">
          <p className="text-body">Enter this code on the verification page:</p>
          <InputCopy
            variant="button"
            label="Verification code"
            value={userCode}
            className="max-w-64"
            data-sound="off"
            onCopy={() => playSound("copy")}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<a href={verificationUrl} target="_blank" rel="noreferrer" />}
            >
              Open verification page
              <IconArrowUpRight data-icon="inline-end" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
      <p role="status" className={progress ? "text-body" : "sr-only"}>
        {progress}
      </p>
      {links && <div className="flex flex-wrap gap-2">{links}</div>}
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body">
          <span className="min-w-0 flex-1">{error}</span>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
      {!prompt && cancel}
    </div>
  );
}

export function ProviderLoginOption({
  ref,
  value,
  label,
  description,
}: {
  ref?: Ref<HTMLButtonElement>;
  value: string;
  label: string;
  description: string | null;
}) {
  const id = useId();

  return (
    <div className="flex items-center gap-3 rounded-control border p-3">
      <RadioGroupItem
        ref={ref}
        id={id}
        value={value}
        aria-labelledby={`${id}-name`}
        aria-describedby={description ? `${id}-help` : undefined}
      />
      <Label htmlFor={id} className="flex-1">
        <span>
          <span id={`${id}-name`} className="block">
            {label}
          </span>
          {description && (
            <span
              id={`${id}-help`}
              className="mt-1 block text-caption font-normal text-muted-foreground"
            >
              {description}
            </span>
          )}
        </span>
      </Label>
    </div>
  );
}

export function ProviderLoginPrompt({
  kind,
  message,
  placeholder,
  value,
  ready,
  busy,
  answering,
  cancel,
  onValueChange,
  onSubmit,
  children,
}: {
  kind: "text" | "secret" | "select" | "manual_code";
  message: string;
  placeholder?: string;
  value: string;
  ready: boolean;
  busy: boolean;
  answering: boolean;
  cancel: ReactNode;
  onValueChange(value: string): void;
  onSubmit(): void;
  children?: ReactNode;
}) {
  const id = useId();

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (!ready || busy) return;
        onSubmit();
      }}
    >
      {kind === "select" ? (
        <>
          <p id={`${id}-label`} className="text-body weight-semibold">
            {message}
          </p>
          <RadioGroup
            aria-labelledby={`${id}-label`}
            value={value}
            disabled={busy}
            onValueChange={(next) => onValueChange(String(next))}
          >
            {children}
          </RadioGroup>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-answer`}>{message}</Label>
          <Input
            autoFocus
            id={`${id}-answer`}
            type={kind === "secret" ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            maxLength={65_536}
            placeholder={placeholder}
            value={value}
            disabled={busy}
            onChange={(event) => onValueChange(event.target.value)}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!ready || busy} loading={answering}>
          Continue
        </Button>
        {cancel}
      </div>
    </form>
  );
}
