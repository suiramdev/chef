import { IconCloudDownload } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCloudDownload";
import type { AgentAccount } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Spinner } from "@chef/ui/components/spinner";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import {
  type ChangeSkills,
  isSkillsSource,
  type SkillLocationOption,
} from "../lib/skill-locations";
import { CommandError } from "./CommandError";

export function InstallSkillDialog({
  account,
  locations,
  disabled,
  change,
}: {
  account: AgentAccount;
  locations: ReadonlyArray<SkillLocationOption>;
  disabled: boolean;
  change: ChangeSkills;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [session, setSession] = useState(0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        if (next) setSession((value) => value + 1);
        setOpen(next);
      }}
    >
      <DialogTrigger
        render={<Button type="button" variant="outline" size="sm" disabled={disabled} />}
      >
        <IconCloudDownload data-icon="inline-start" aria-hidden="true" />
        Add from skills.sh
      </DialogTrigger>
      <DialogContent className="max-h-full overflow-y-auto sm:max-w-lg" showCloseButton={!pending}>
        <InstallForm
          key={session}
          account={account}
          locations={locations}
          change={change}
          pending={pending}
          setPending={setPending}
          onDone={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function InstallForm({
  account,
  locations,
  change,
  pending,
  setPending,
  onDone,
}: {
  account: AgentAccount;
  locations: ReadonlyArray<SkillLocationOption>;
  change: ChangeSkills;
  pending: boolean;
  setPending(pending: boolean): void;
  onDone(): void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState("");
  const [locationKey, setLocationKey] = useState(locations[0]?.key);
  const [invalid, setInvalid] = useState<string>();
  const [error, setError] = useState<string>();
  const location = locations.find((item) => item.key === locationKey) ?? locations[0];
  const trimmed = source.trim();
  const items = locations.map((item) => ({ value: item.key, label: item.label }));

  useEffect(() => {
    if (invalid) input.current?.focus();
  }, [invalid]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending || !location) return;

    if (!isSkillsSource(trimmed) || trimmed.length === 0) {
      setInvalid("Enter a repository like owner/repo, owner/repo@skill, or a Git URL.");

      return;
    }

    setPending(true);
    setInvalid(undefined);
    setError(undefined);

    try {
      await change({
        type: "install-skill",
        agentAccountId: account.id,
        target: location.target,
        source: trimmed,
      });
    } catch (failure) {
      setError(userMessage(failure));
      setPending(false);

      return;
    }

    setPending(false);
    onDone();
    toast.success(`Installed from ${trimmed}`);
  }

  return (
    <form
      className="grid gap-4"
      aria-label="Add from skills.sh"
      noValidate
      onSubmit={(event) => void submit(event)}
    >
      <DialogHeader>
        <DialogTitle>Add from skills.sh</DialogTitle>
        <DialogDescription>
          Installs for Claude Code with the skills CLI. Find sources on{" "}
          <a href="https://skills.sh" target="_blank" rel="noreferrer" className="underline">
            skills.sh
          </a>
          .
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={invalid !== undefined || undefined}>
          <FieldLabel htmlFor={`${id}-source`}>Source</FieldLabel>
          <Input
            ref={input}
            id={`${id}-source`}
            value={source}
            disabled={pending}
            spellCheck={false}
            autoComplete="off"
            placeholder="vercel-labs/agent-skills"
            aria-invalid={invalid !== undefined || undefined}
            onChange={(event) => {
              setSource(event.target.value);
              setInvalid(undefined);
            }}
          />
          {invalid ? (
            <FieldError>{invalid}</FieldError>
          ) : (
            <FieldDescription>
              owner/repo installs every skill in it; owner/repo@skill installs one.
            </FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-location`}>Install for</FieldLabel>
          <Select
            items={items}
            value={location?.key}
            disabled={pending}
            onValueChange={(next) => next && setLocationKey(next)}
          >
            <SelectTrigger id={`${id}-location`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </FieldGroup>
      {error && <CommandError message={error} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
          {pending && <Spinner data-icon="inline-start" aria-hidden />}
          {pending ? "Installing…" : "Install"}
        </Button>
      </DialogFooter>
    </form>
  );
}
