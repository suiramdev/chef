import type { MemberRole } from "@chef/protocol/team";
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@chef/ui/components/field";
import { Input } from "@chef/ui/components/input";
import { InputCopy } from "@chef/ui/components/input-copy";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Spinner } from "@chef/ui/components/spinner";
import { useId, useState } from "react";

import { userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { type ActOnTeam, roleChoices } from "../model/team";

export function InviteDialog({
  open,
  onOpenChange,
  teamName,
  act,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  teamName: string;
  act: ActOnTeam;
}) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<MemberRole>("member");
  const [link, setLink] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const invite = async () => {
    const invited = email.trim();

    if (!/^[^\s@]+@[^\s@]+$/.test(invited)) {
      setError("Enter an email like you@example.com.");

      return;
    }

    setPending(true);
    setError(null);

    try {
      setLink((await act({ type: "invite", email: invited, role })).inviteLink);
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        {link ? (
          <>
            <DialogHeader>
              <DialogTitle>Send this link to {email.trim()}</DialogTitle>
              <DialogDescription>
                Chef doesn’t send it for you, and can’t show it again. It works once, for 7 days,
                and whoever has it can join as {email.trim()}.
              </DialogDescription>
            </DialogHeader>
            <InputCopy variant="button" label="Invite link" value={link} />
            <DialogFooter>
              <DialogClose render={<Button type="button" />}>Done</DialogClose>
            </DialogFooter>
          </>
        ) : (
          <form
            noValidate
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              void invite();
            }}
          >
            <DialogHeader>
              <DialogTitle>Invite someone to {teamName}</DialogTitle>
              <DialogDescription>
                You get a link to send them. They join with it from Settings, in their own Chef.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
                <Input
                  id={`${id}-email`}
                  type="email"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="teammate@example.com"
                  value={email}
                  disabled={pending}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
                <Select
                  items={roleChoices}
                  value={role}
                  disabled={pending}
                  onValueChange={(next: MemberRole | null) => next && setRole(next)}
                >
                  <SelectTrigger id={`${id}-role`} aria-describedby={`${id}-role-hint`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleChoices.map(({ value, label }) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription id={`${id}-role-hint`}>
                  Admins can invite people, change roles and remove members.
                </FieldDescription>
              </Field>
            </FieldGroup>
            {error && <CommandError message={error} />}
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>
                Cancel
              </DialogClose>
              <Button type="submit" disabled={pending}>
                {pending && <Spinner data-icon="inline-start" aria-hidden />}
                Create invite link
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
