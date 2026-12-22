import { IconGithub } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGithub";
import { IconUserGroup } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUserGroup";
import { type Admission, parseInviteLink } from "@chef/protocol/team";
import { Button } from "@chef/ui/components/button";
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
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { Spinner } from "@chef/ui/components/spinner";
import { type ComponentProps, type ReactNode, useEffect, useId, useState } from "react";

import { team, type TeamOffer, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { roleLabels } from "../model/team";
import { Mono } from "./device-parts";

const headerTile =
  "grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40 text-foreground [&_svg]:size-5";

const minimumPasswordLength = 8;

type Found = { readonly offer: TeamOffer; readonly secret: string | null };

export function JoinTeamDialog({
  open,
  onOpenChange,
  address,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  address: string | null;
}) {
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) void team.cancelEntry();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        {found ? (
          <EnterTeam
            found={found}
            busy={busy}
            setBusy={setBusy}
            onBack={() => setFound(null)}
            onDone={() => onOpenChange(false)}
          />
        ) : (
          <FindTeam initial={address ?? ""} busy={busy} setBusy={setBusy} onFound={setFound} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function JoinHeader({ title, children }: { title: string; children: ReactNode }) {
  return (
    <DialogHeader>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={headerTile}>
          <IconUserGroup />
        </span>
        <div className="min-w-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </div>
      </div>
    </DialogHeader>
  );
}

function TextField({
  label,
  hint,
  ...input
}: { label: string; hint?: string } & Omit<ComponentProps<typeof Input>, "id" | "className">) {
  const id = useId();

  return (
    <Field data-disabled={input.disabled || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        spellCheck={false}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
      />
      {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
    </Field>
  );
}

function FindTeam({
  initial,
  busy,
  setBusy,
  onFound,
}: {
  initial: string;
  busy: boolean;
  setBusy(busy: boolean): void;
  onFound(found: Found): void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const find = async () => {
    setBusy(true);
    setError(null);

    try {
      onFound({
        offer: await team.inspect(value),
        secret: parseInviteLink(value)?.secret ?? null,
      });
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void find();
      }}
    >
      <JoinHeader title="Join a team">
        Paste the invite link an admin sent you. To set up a new team or sign in again, enter the
        team host’s address.
      </JoinHeader>
      <TextField
        label="Invite link or address"
        hint="Use https, or http on this computer or a private network like Tailscale."
        autoFocus
        autoComplete="off"
        placeholder="https://team.example.com"
        value={value}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
      />
      {error && <CommandError message={error} />}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          Continue
        </Button>
      </DialogFooter>
    </form>
  );
}

const copy = {
  setup: { title: "Set up your team", submit: "Create team" },
  invite: { title: "Join", submit: "Join team" },
  "sign-in": { title: "Sign in to", submit: "Sign in" },
} as const;

function EnterTeam({
  found: { offer, secret },
  busy,
  setBusy,
  onBack,
  onDone,
}: {
  found: Found;
  busy: boolean;
  setBusy(busy: boolean): void;
  onBack(): void;
  onDone(): void;
}) {
  const kind = offer.setup ? "setup" : offer.invite ? "invite" : "sign-in";
  const [teamName, setTeamName] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(offer.invite?.email ?? "");
  const [password, setPassword] = useState("");
  const [inBrowser, setInBrowser] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const github = offer.signInMethods.some((method) => method.type === "github");
  const { address } = offer;

  useEffect(() => () => setBusy(false), [setBusy]);

  const admission: Admission | null =
    kind === "setup"
      ? { type: "setup", setupCode, teamName: teamName.trim() }
      : secret === null
        ? null
        : { type: "invite", secret };

  const missing = (withPassword: boolean): string | null => {
    if (kind === "setup" && setupCode.trim() === "")
      return "Enter the setup code chef-team printed when it started.";

    if (kind === "setup" && teamName.trim() === "") return "Give the team a name.";
    if (!withPassword) return null;
    if (kind !== "sign-in" && name.trim() === "") return "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+$/.test(email.trim())) return "Enter an email like you@example.com.";

    if (kind !== "sign-in" && password.length < minimumPasswordLength)
      return `Use a password of at least ${minimumPasswordLength} characters.`;

    return password === "" ? "Enter your password." : null;
  };

  const enter = async (method: "password" | "github") => {
    const problem = missing(method === "password");

    setError(problem);

    if (problem !== null) return;
    setBusy(true);
    setInBrowser(method === "github");

    try {
      await team.enter(
        method === "github"
          ? { type: "github", address, admission }
          : admission
            ? { type: "sign-up", address, admission, name, email, password }
            : { type: "sign-in", address, email, password },
      );

      onDone();
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setBusy(false);
      setInBrowser(false);
    }
  };

  if (inBrowser)
    return (
      <>
        <JoinHeader title="Continue in your browser">
          Sign in to GitHub in the page that opened, then come back here.
        </JoinHeader>
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner aria-hidden />
          Waiting for GitHub…
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => void team.cancelEntry()}>
            Cancel
          </Button>
        </DialogFooter>
      </>
    );

  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        void enter("password");
      }}
    >
      <JoinHeader
        title={kind === "setup" ? copy.setup.title : `${copy[kind].title} ${offer.team.name}`}
      >
        {kind === "setup" ? (
          <>
            Nobody has joined this team host yet, so you become the team’s admin. Its setup code is
            in the output of <Mono>chef-team serve</Mono>.
          </>
        ) : offer.invite ? (
          `You’re invited as ${offer.invite.role === "admin" ? "an" : "a"} ${roleLabels[offer.invite.role].toLowerCase()}, on ${address}.`
        ) : (
          `On ${address}. If you’re new to this team, ask an admin for an invite link.`
        )}
      </JoinHeader>
      <FieldGroup>
        {kind === "setup" && (
          <>
            <TextField
              label="Setup code"
              autoFocus
              autoComplete="off"
              placeholder="7KQM-4XPD-92AB"
              value={setupCode}
              disabled={busy}
              onChange={(event) => setSetupCode(event.target.value)}
            />
            <TextField
              label="Team name"
              autoComplete="off"
              maxLength={64}
              value={teamName}
              disabled={busy}
              onChange={(event) => setTeamName(event.target.value)}
            />
          </>
        )}
        {github && (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void enter("github")}
            >
              <IconGithub data-icon="inline-start" aria-hidden="true" />
              Continue with GitHub
            </Button>
            <FieldSeparator>or with a password</FieldSeparator>
          </>
        )}
        {kind !== "sign-in" && (
          <TextField
            label="Your name"
            hint="Your teammates see it."
            autoFocus={kind === "invite"}
            autoComplete="name"
            maxLength={64}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        )}
        <TextField
          label="Email"
          hint={kind === "invite" ? "The invite is for this email." : undefined}
          type="email"
          autoFocus={kind === "sign-in"}
          autoComplete="username"
          value={email}
          disabled={busy || kind === "invite"}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField
          label="Password"
          hint={kind === "sign-in" ? undefined : `At least ${minimumPasswordLength} characters.`}
          type="password"
          autoComplete={kind === "sign-in" ? "current-password" : "new-password"}
          value={password}
          disabled={busy}
          onChange={(event) => setPassword(event.target.value)}
        />
      </FieldGroup>
      {error && <CommandError message={error} />}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>
          Back
        </Button>
        <Button type="submit" disabled={busy}>
          {busy && <Spinner data-icon="inline-start" aria-hidden />}
          {copy[kind].submit}
        </Button>
      </DialogFooter>
    </form>
  );
}
