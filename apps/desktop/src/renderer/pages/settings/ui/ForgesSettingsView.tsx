import { plural } from "@chef/client-runtime/plural";
import type { ForgeProvider } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { LoadingText } from "@chef/ui/components/spinner";
import { Switch } from "@chef/ui/components/switch";
import { IconBack } from "@pixilui/icons/react/back";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { RepositoryIconView } from "../../../entities/repository";
import { ToolStatusBadge, ToolStatusIcon } from "../lib/tools";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsRowSkeleton,
  SettingsSection,
  SettingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

const code = (text: string) => <code className="rounded bg-muted px-1 font-mono">{text}</code>;

type ToolStatus = "installed" | "missing" | "error";

export function RefreshSourceControl({
  checking,
  onRefresh,
}: {
  checking: boolean;
  onRefresh(): void;
}) {
  return (
    <Button type="button" variant="outline" size="sm" disabled={checking} onClick={onRefresh}>
      <IconRegenerate aria-hidden="true" />
      Refresh source control
    </Button>
  );
}

export function ToolsNotice({ loading, error }: { loading: boolean; error: string | undefined }) {
  return (
    <>
      <p role="status" className={loading ? "text-body" : "sr-only"}>
        {loading && <LoadingText>Looking for installed tools…</LoadingText>}
      </p>
      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

export function CliVersionBadge({
  cli,
  release,
  version,
}: {
  cli: string;
  release: string | undefined;
  version: string | undefined;
}) {
  return (
    <Badge variant="secondary" title={version}>
      {cli} {release ? `v${release}` : "Installed"}
    </Badge>
  );
}

export function GitTool({ status, version }: { status: ToolStatus; version: string | undefined }) {
  return (
    <SettingsSection title="Git" description="Local repositories and cloning from a Git URL.">
      <SettingsCard>
        <article aria-label="git" className="flex items-start gap-3 px-4 py-3">
          <ToolStatusIcon status={status} className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="font-mono text-subtitle weight-semibold">git</h3>
            {version && (
              <p className="mt-0.5 font-mono text-caption break-all text-muted-foreground">
                {version}
              </p>
            )}
            {status === "missing" && (
              <p className="mt-0.5 text-caption text-muted-foreground">
                Install Git, then refresh. It must be on the local service’s PATH.
              </p>
            )}
            {status === "error" && (
              <p className="mt-0.5 text-caption text-muted-foreground">
                Git was found but did not answer its version command correctly.
              </p>
            )}
          </div>
          <ToolStatusBadge status={status} />
        </article>
      </SettingsCard>
    </SettingsSection>
  );
}

export function ForgeRow({
  forge,
  label,
  summary,
  badge,
}: {
  forge: ForgeProvider;
  label: string;
  summary: string;
  badge: ReactNode;
}) {
  return (
    <li>
      <Link to="/settings/source-control/$forge" params={{ forge }} className={settingsLinkRow}>
        <SettingsRow
          icon={<RepositoryIconView avatarUrl={null} provider={forge} />}
          title={label}
          description={summary}
        >
          {badge}
          <SettingsRowChevron />
        </SettingsRow>
      </Link>
    </li>
  );
}

export function SourceControlSettingsView({
  signedIn,
  actions,
  notice,
  git,
  children,
}: {
  signedIn: number;
  actions: ReactNode;
  notice?: ReactNode;
  git?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Workspace"
      title="Source control"
      description="Chef uses your local Git and reuses the sign-ins of gh, glab, tea and fj. It never stores a token."
      actions={actions}
    >
      {notice}
      {git}
      <SettingsSection
        title="Hosting services"
        description={`Pull requests, issues and the Clone / Open repository picker. ${plural(signedIn, "account")} signed in.`}
      >
        <SettingsCard render={<ul aria-label="Hosting services" />}>{children}</SettingsCard>
      </SettingsSection>
    </SettingsPage>
  );
}

const back = (
  <Button
    variant="ghost"
    size="sm"
    render={<Link to="/settings/source-control" aria-label="Back to source control" />}
    className="text-muted-foreground"
  >
    <IconBack aria-hidden="true" />
    Source control
  </Button>
);

export function ForgeNotFound() {
  return (
    <SettingsPage back={back} title="Service not found">
      <p role="alert" className="text-body text-muted-foreground">
        Chef doesn’t support this hosting service. Pick one from Source control.
      </p>
    </SettingsPage>
  );
}

export function ForgeSettingsView({
  forge,
  label,
  cli,
  actions,
  notice,
  children,
}: {
  forge: ForgeProvider;
  label: string;
  cli: string;
  actions: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      back={back}
      eyebrow="Source control"
      title={label}
      description={
        <>
          Chef reuses the hosts you signed in to with {code(cli)}. Sign in or out with the CLI, then
          refresh.
        </>
      }
      icon={
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-control border bg-muted/40 [&_img]:size-6 [&_svg]:size-5"
        >
          <RepositoryIconView avatarUrl={null} provider={forge} />
        </span>
      }
      actions={actions}
    >
      {notice}
      {children}
    </SettingsPage>
  );
}

export function UnavailableCli({
  status,
  title,
  cli,
  signInCommand,
}: {
  status: "missing" | "error";
  title: string;
  cli: string;
  signInCommand: string;
}) {
  return (
    <SettingsRow
      icon={<ToolStatusIcon status={status} />}
      title={<span className="font-mono">{cli}</span>}
      description={
        status === "missing" ? (
          <>
            {cli} isn’t installed. Install the {title} CLI, sign in with {code(signInCommand)}, then
            refresh.
          </>
        ) : (
          `${cli} was found but didn’t answer its version command.`
        )
      }
    />
  );
}

export function ForgeHostsNotice({
  state,
  title,
  cli,
  signInCommand,
  problem,
}: {
  state: "checking" | "missing" | "failed" | "signed-out";
  title: string;
  cli: string;
  signInCommand: string;
  problem?: string;
}) {
  if (state === "checking")
    return (
      <div role="status">
        <span className="sr-only">Checking {cli}…</span>
        <SettingsRowSkeleton />
      </div>
    );

  if (state === "missing")
    return (
      <SettingsRow
        icon={<IconProgress />}
        title={`${cli} isn’t installed`}
        description={
          <>
            Install the {title} CLI, sign in with {code(signInCommand)}, then refresh.
          </>
        }
      />
    );

  if (state === "failed")
    return (
      <SettingsRow
        icon={<IconWarning />}
        title={`Couldn’t read your ${cli} sign-ins`}
        description={problem ?? `Check your CLI configuration or update ${cli}, then refresh.`}
      />
    );

  return (
    <SettingsRow
      icon={<IconProgress />}
      title="Not signed in"
      description={<>Sign in with {code(signInCommand)} in a terminal, then refresh.</>}
    />
  );
}

export function ForgeHostRow({
  forge,
  hostname,
  login,
  signInCommand,
  enabled,
  onEnabledChange,
}: {
  forge: ForgeProvider;
  hostname: string;
  login: string | null;
  signInCommand: string;
  enabled: boolean;
  onEnabledChange(enabled: boolean): void;
}) {
  return (
    <li>
      <SettingsRow
        icon={<RepositoryIconView avatarUrl={null} provider={forge} />}
        title={hostname}
        description={
          login ? (
            `Signed in as ${login}. Off = hide from Clone / Open; sign-in kept.`
          ) : (
            <>Couldn’t verify this sign-in. Run {code(signInCommand)}.</>
          )
        }
      >
        <div className="flex flex-col items-end gap-1">
          <span aria-hidden="true" className="text-caption text-muted-foreground">
            Show in repository picker
          </span>
          <Switch
            aria-label={`Show ${hostname} in the repository picker`}
            checked={enabled}
            onCheckedChange={(checked) => onEnabledChange(checked)}
          />
        </div>
      </SettingsRow>
    </li>
  );
}

export function ForgeHostList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ul aria-label={`${title} hosts`} className="divide-y">
      {children}
    </ul>
  );
}

export function ForgeHostsView({ badge, children }: { badge?: ReactNode; children: ReactNode }) {
  return (
    <SettingsSection
      title="Hosts"
      description="Each switch only controls the Clone / Open repository picker — not pull requests already in your projects."
      action={badge && <div className="shrink-0 self-start">{badge}</div>}
    >
      <SettingsCard>{children}</SettingsCard>
    </SettingsSection>
  );
}
