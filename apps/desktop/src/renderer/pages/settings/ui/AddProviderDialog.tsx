import { IconClaudeai } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconClaudeai";
import { IconOpenaiCodex } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconOpenaiCodex";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@chef/ui/components/dialog";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@chef/ui/components/radio-group";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { ProviderSignIn } from "./ProviderSignIn";

export function AddProviderDialog({
  disabled,
  triggerRef,
  onAdded,
}: {
  disabled: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onAdded: (id: string, name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setSession((value) => value + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger
        ref={triggerRef}
        render={<Button type="button" size="sm" disabled={disabled} />}
      >
        <IconPlusMedium aria-hidden="true" />
        Add Provider
      </DialogTrigger>
      <DialogContent className="flex max-h-full flex-col" finalFocus={triggerRef}>
        <ScrollArea className="-m-4 flex min-h-0 flex-col">
          <div className="grid gap-4 p-4">
            <ProviderForm
              key={session}
              onAdded={(id, name) => {
                onAdded(id, name);
                setOpen(false);
              }}
            />
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

function ProviderForm({ onAdded }: { onAdded: (id: string, name: string) => void }) {
  const id = useId();
  const { view } = useDesktopState();
  const [slot] = useState(() => `new:${crypto.randomUUID()}` as const);
  const login = useEnvironmentStore((state) => state.accountLogins[slot]?.login);
  const releaseLogin = useEnvironmentStore((state) => state.releaseLogin);
  const [provider, setProvider] = useState<"claude" | null>(null);
  const [stage, setStage] = useState<"provider" | "profile" | "connect">("provider");
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const added = useRef(false);

  useEffect(() => () => releaseLogin(slot), [releaseLogin, slot]);

  useEffect(() => {
    if (login?.status !== "completed" || added.current) return;
    added.current = true;
    onAdded(login.agentAccountId, name.trim());
  }, [login, name, onAdded]);

  function continueWithName() {
    const value = name.trim();
    const taken =
      view.status === "ready" &&
      view.snapshot.agentAccounts.some(
        (account) => account.harnessId === provider && account.name === value,
      );

    const problem =
      !value || value.length > 64
        ? "Enter a name between 1 and 64 characters."
        : taken
          ? "An account with this name already exists for Claude Code."
          : null;

    setNameError(problem);

    if (problem) nameInput.current?.focus();
    else setStage("connect");
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add Provider</DialogTitle>
        <DialogDescription>
          {stage === "provider"
            ? "Choose a provider to connect."
            : stage === "profile"
              ? "Name a separate Claude Code profile. A Claude subscription is required."
              : "Sign in with your Claude subscription in the browser."}
        </DialogDescription>
      </DialogHeader>
      {stage === "provider" ? (
        <>
          <p id={`${id}-provider-label`} className="text-sm font-medium">
            Provider
          </p>
          <RadioGroup
            aria-labelledby={`${id}-provider-label`}
            value={provider}
            onValueChange={(value) => {
              if (value === "claude") setProvider(value);
            }}
          >
            <div className="flex items-center gap-3 rounded-lg border p-3">
              <RadioGroupItem
                id={`${id}-claude`}
                value="claude"
                aria-labelledby={`${id}-claude-name`}
                aria-describedby={`${id}-claude-help`}
              />
              <Label htmlFor={`${id}-claude`} className="flex-1">
                <IconClaudeai aria-hidden="true" />
                <span>
                  <span id={`${id}-claude-name`} className="block">
                    Claude Code
                  </span>
                  <span
                    id={`${id}-claude-help`}
                    className="mt-1 block text-xs font-normal text-muted-foreground"
                  >
                    Connect a Claude subscription.
                  </span>
                </span>
              </Label>
            </div>
            <div className="flex items-center gap-3 rounded-lg border p-3">
              <RadioGroupItem
                id={`${id}-codex`}
                value="codex"
                aria-labelledby={`${id}-codex-name`}
                disabled
                aria-describedby={`${id}-codex-help`}
              />
              <Label htmlFor={`${id}-codex`} className="flex-1">
                <IconOpenaiCodex aria-hidden="true" />
                <span>
                  <span id={`${id}-codex-name`} className="block">
                    Codex
                  </span>
                  <span
                    id={`${id}-codex-help`}
                    className="mt-1 block text-xs font-normal text-muted-foreground"
                  >
                    Not available in this Chef build.
                  </span>
                </span>
              </Label>
            </div>
          </RadioGroup>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="button" disabled={!provider} onClick={() => setStage("profile")}>
              Continue
            </Button>
          </DialogFooter>
        </>
      ) : stage === "profile" ? (
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            continueWithName();
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={`${id}-name`}>Account name</Label>
            <Input
              id={`${id}-name`}
              ref={nameInput}
              autoFocus
              name="accountName"
              autoComplete="off"
              maxLength={64}
              value={name}
              aria-invalid={nameError !== null}
              aria-describedby={nameError ? `${id}-name-error` : undefined}
              onChange={(event) => setName(event.target.value)}
            />
            {nameError && (
              <p id={`${id}-name-error`} role="alert" className="text-sm text-destructive">
                {nameError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStage("provider");
                setNameError(null);
              }}
            >
              Back
            </Button>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="submit">Continue</Button>
          </DialogFooter>
        </form>
      ) : (
        <>
          <div className="space-y-3">
            <p className="text-sm font-medium">{name.trim()} · Claude Code</p>
            <ProviderSignIn
              target={{ kind: "new", slot, harnessId: "claude" }}
              accountName={name.trim()}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                releaseLogin(slot);
                setStage("profile");
              }}
            >
              Back
            </Button>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
          </DialogFooter>
        </>
      )}
    </>
  );
}
