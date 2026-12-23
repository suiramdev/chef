import { IconEmail1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEmail1";
import { IconUser } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUser";
import { IconUserAdd } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUserAdd";
import { IconUserRemove } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUserRemove";
import type { Invite, Member, MemberRole } from "@chef/protocol/team";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { type ActOnTeam, type PeopleLoad, roleChoices, roleLabels } from "../model/team";
import { InviteDialog } from "./InviteDialog";
import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export function TeamPeopleSections({
  load,
  act,
  self,
  teamName,
}: {
  load: PeopleLoad;
  act: ActOnTeam;
  self: Member;
  teamName: string;
}) {
  const [inviting, setInviting] = useState(false);
  const admin = self.role === "admin";

  if (load.status === "loading")
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
        <Spinner aria-hidden />
        Loading members…
      </div>
    );

  if (load.status === "failed") return <CommandError message={load.message} />;

  const { members, invites } = load.people;

  return (
    <>
      <SettingsSection
        title="Members"
        description={
          admin
            ? "Admins invite people, change roles and remove members."
            : "Only admins can invite people, change roles or remove members."
        }
        action={
          admin && (
            <Button type="button" onClick={() => setInviting(true)}>
              <IconUserAdd data-icon="inline-start" aria-hidden="true" />
              Invite someone
            </Button>
          )
        }
      >
        <SettingsCard render={<ul aria-label="Members" />}>
          {members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              self={member.id === self.id}
              manage={admin}
              act={act}
              teamName={teamName}
            />
          ))}
        </SettingsCard>
      </SettingsSection>
      {invites.length > 0 && (
        <SettingsSection
          title="Pending invites"
          description={
            admin
              ? "Lost a link? Invite the same email again for a new one."
              : "People an admin has invited, who haven’t joined yet."
          }
        >
          <SettingsCard render={<ul aria-label="Pending invites" />}>
            {invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} manage={admin} act={act} />
            ))}
          </SettingsCard>
        </SettingsSection>
      )}
      <InviteDialog
        key={inviting ? "open" : "closed"}
        open={inviting}
        onOpenChange={setInviting}
        teamName={teamName}
        act={act}
      />
    </>
  );
}

function useRowAction(act: ActOnTeam) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (...[action]: Parameters<ActOnTeam>) => {
    setPending(true);
    setError(null);

    try {
      await act(action);

      return true;
    } catch (cause) {
      setError(userMessage(cause));

      return false;
    } finally {
      setPending(false);
    }
  };

  return { pending, error, run };
}

function RowError({ message }: { message: string }) {
  return (
    <p role="alert" className="px-4 pb-3 text-xs text-destructive">
      {message}
    </p>
  );
}

function MemberRow({
  member,
  self,
  manage,
  act,
  teamName,
}: {
  member: Member;
  self: boolean;
  manage: boolean;
  act: ActOnTeam;
  teamName: string;
}) {
  const { pending, error, run } = useRowAction(act);
  const [removing, setRemoving] = useState(false);

  return (
    <li aria-label={member.name}>
      <SettingsRow
        icon={<IconUser />}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {member.name}
            {self && <Badge variant="secondary">You</Badge>}
          </span>
        }
        description={
          <span className="break-all">
            {member.email} · Joined {day.format(new Date(member.joinedAt))}
          </span>
        }
      >
        {manage ? (
          <>
            <Select
              items={roleChoices}
              value={member.role}
              disabled={pending}
              onValueChange={(role: MemberRole | null) => {
                if (role && role !== member.role)
                  void run({ type: "set-role", memberId: member.id, role });
              }}
            >
              <SelectTrigger size="sm" className="w-28" aria-label={`Role of ${member.name}`}>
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
            {self ? (
              <span aria-hidden="true" className="size-7 shrink-0" />
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={pending}
                aria-label={`Remove ${member.name}`}
                onClick={() => setRemoving(true)}
              >
                <IconUserRemove aria-hidden="true" />
              </Button>
            )}
          </>
        ) : (
          <Badge variant="outline">{roleLabels[member.role]}</Badge>
        )}
      </SettingsRow>
      {error && <RowError message={error} />}
      <RemoveMemberDialog
        key={removing ? "open" : "closed"}
        open={removing}
        onOpenChange={setRemoving}
        member={member}
        teamName={teamName}
        act={act}
      />
    </li>
  );
}

function InviteRow({ invite, manage, act }: { invite: Invite; manage: boolean; act: ActOnTeam }) {
  const { pending, error, run } = useRowAction(act);

  return (
    <li aria-label={invite.email}>
      <SettingsRow
        icon={<IconEmail1 />}
        title={<span className="break-all">{invite.email}</span>}
        description={`${roleLabels[invite.role]} · Expires ${day.format(new Date(invite.expiresAt))}`}
      >
        {manage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            aria-label={`Revoke the invite for ${invite.email}`}
            onClick={() => void run({ type: "revoke-invite", inviteId: invite.id })}
          >
            Revoke
          </Button>
        )}
      </SettingsRow>
      {error && <RowError message={error} />}
    </li>
  );
}

function RemoveMemberDialog({
  open,
  onOpenChange,
  member,
  teamName,
  act,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  member: Member;
  teamName: string;
  act: ActOnTeam;
}) {
  const { pending, error, run } = useRowAction(act);

  const remove = async () => {
    if (await run({ type: "remove-member", memberId: member.id }))
      toast.success(`${member.name} removed from ${teamName}`);
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-125">
        <AlertDialogHeader>
          <AlertDialogMedia>
            <IconUserRemove className="text-destructive" />
          </AlertDialogMedia>
          <AlertDialogTitle>
            Remove {member.name} from {teamName}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            They’re signed out of the team at once. Servers linked to it may still accept them for
            up to 15 minutes. To let them back in, invite them again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <CommandError message={error} />}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => void remove()}
          >
            {pending && <Spinner data-icon="inline-start" aria-hidden />}
            Remove {member.name}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
