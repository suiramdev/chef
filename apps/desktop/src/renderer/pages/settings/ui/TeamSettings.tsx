import { IconGithub } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGithub";
import { IconUser } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUser";
import { IconUserGroup } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconUserGroup";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";
import { toast } from "sonner";

import { team, type TeamMembership, userMessage } from "../../../shared/api";
import { CommandError } from "../../../shared/ui/command-error";
import { type ActOnTeam, roleLabels, useTeam, useTeamPeople } from "../model/team";
import { StatusDot } from "./device-parts";
import { JoinTeamDialog } from "./JoinTeamDialog";
import { SettingsCard, SettingsPage, SettingsRow, SettingsSection } from "./SettingsLayout";
import { TeamPeopleSections } from "./TeamPeopleSections";

const description =
  "The people you share missions with. A team lives on a team host that one of you runs, apart from any server.";

const statusLabels: Record<TeamMembership["status"], string> = {
  "signed-in": "Signed in",
  unreachable: "Team host unreachable",
  "signed-out": "Signed out by the team host",
};

export function TeamSettings() {
  const { load, refresh } = useTeam();
  const [joining, setJoining] = useState(false);
  const membership = load.status === "ready" ? load.membership : null;

  return (
    <SettingsPage eyebrow="Preferences" title="Team" description={description}>
      {load.status === "loading" ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Spinner aria-hidden />
          Loading your team…
        </div>
      ) : load.status === "failed" ? (
        <CommandError message={load.message} />
      ) : load.membership === null ? (
        <NoTeam onJoin={() => setJoining(true)} />
      ) : (
        <JoinedTeam
          membership={load.membership}
          refresh={refresh}
          onSignIn={() => setJoining(true)}
        />
      )}
      <JoinTeamDialog
        key={joining ? "open" : "closed"}
        open={joining}
        onOpenChange={setJoining}
        address={membership?.address ?? null}
      />
    </SettingsPage>
  );
}

function NoTeam({ onJoin }: { onJoin(): void }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconUserGroup aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>You haven’t joined a team</EmptyTitle>
        <EmptyDescription>
          Join with the invite link an admin sent you. To start a team, run chef-team on a machine
          of yours and join with its setup code.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" onClick={onJoin}>
          Join a team
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function JoinedTeam({
  membership: { address, session, status },
  refresh,
  onSignIn,
}: {
  membership: TeamMembership;
  refresh(): Promise<void>;
  onSignIn(): void;
}) {
  const [pending, setPending] = useState<"refresh" | "sign-out" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { member, githubLogin, hasPassword } = session;
  const signedIn = status === "signed-in";
  const { load, act } = useTeamPeople(signedIn);
  const offersGitHub = signedIn && load.status === "ready" && load.people.offersGitHub;

  const signOut = async () => {
    setPending("sign-out");
    setError(null);

    try {
      const { ended } = await team.signOut();

      if (ended) toast.success(`Signed out of ${session.team.name}`);
      else
        toast.warning(`Signed out of ${session.team.name} on this computer`, {
          description:
            "The team host couldn’t be reached, so it still counts this sign-in until it goes unused for 30 days.",
        });
    } catch (cause) {
      setError(userMessage(cause));
      setPending(null);
    }
  };

  const retry = async () => {
    setPending("refresh");
    await refresh();
    setPending(null);
  };

  return (
    <>
      <SettingsSection
        title="Your team"
        description={
          status === "signed-out"
            ? "The team host ended this sign-in. Sign in again, or remove the team from Chef."
            : "Chef joins one team at a time. Your account stays in the team after you sign out."
        }
        action={
          <Button
            type="button"
            variant="outline"
            disabled={pending !== null}
            onClick={() => void signOut()}
          >
            {pending === "sign-out" && <Spinner data-icon="inline-start" aria-hidden />}
            {status === "signed-out" ? "Remove team" : "Sign out"}
          </Button>
        }
      >
        {error && <CommandError message={error} />}
        <SettingsCard>
          <SettingsRow
            icon={<IconUserGroup />}
            title={session.team.name}
            description={
              <span className="flex flex-wrap items-center gap-x-1.5">
                <StatusDot tone={status === "signed-in" ? "online" : "warning"} />
                <span role="status">{statusLabels[status]}</span>
                <span aria-hidden="true">·</span>
                <span className="break-all">{address}</span>
              </span>
            }
          >
            {status === "unreachable" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending !== null}
                onClick={() => void retry()}
              >
                Try again
              </Button>
            )}
            {status === "signed-out" && (
              <Button type="button" size="sm" disabled={pending !== null} onClick={onSignIn}>
                Sign in again
              </Button>
            )}
          </SettingsRow>
          <SettingsRow
            icon={<IconUser />}
            title={member.name}
            description={
              <span className="flex flex-wrap items-center gap-x-1.5">
                <span className="break-all">{member.email}</span>
                {githubLogin !== null && (
                  <span className="inline-flex items-center gap-1">
                    <IconGithub aria-hidden="true" className="size-3" />
                    {githubLogin}
                  </span>
                )}
              </span>
            }
          >
            <Badge variant="outline">{roleLabels[member.role]}</Badge>
            {offersGitHub && (githubLogin === null || hasPassword) && (
              <GitHubButton connected={githubLogin !== null} act={act} onError={setError} />
            )}
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      {signedIn && (
        <TeamPeopleSections load={load} act={act} self={member} teamName={session.team.name} />
      )}
    </>
  );
}

function GitHubButton({
  connected,
  act,
  onError,
}: {
  connected: boolean;
  act: ActOnTeam;
  onError(message: string | null): void;
}) {
  const [waiting, setWaiting] = useState(false);

  const change = async () => {
    setWaiting(true);
    onError(null);

    try {
      await act({ type: connected ? "disconnect-github" : "connect-github" });
    } catch (cause) {
      onError(userMessage(cause));
    } finally {
      setWaiting(false);
    }
  };

  if (waiting && !connected)
    return (
      <>
        <span role="status" className="text-xs text-muted-foreground">
          Continue in your browser…
        </span>
        <Button type="button" variant="outline" size="sm" onClick={() => void team.cancelEntry()}>
          Cancel
        </Button>
      </>
    );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={waiting}
      onClick={() => void change()}
    >
      <IconGithub data-icon="inline-start" aria-hidden="true" />
      {connected ? "Disconnect GitHub" : "Connect GitHub"}
    </Button>
  );
}
