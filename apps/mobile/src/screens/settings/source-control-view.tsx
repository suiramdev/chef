import type { ReactNode } from "react";

import { Button } from "../../ui/controls";
import { Problem } from "../../ui/feedback";
import { Group, Note, Row, SectionHeader } from "../../ui/list";

export function SourceControlView({
  git,
  children,
}: {
  readonly git?: string | null;
  readonly children: ReactNode;
}) {
  return (
    <>
      <SectionHeader title="Git" />
      <Group>
        <Row icon="git-branch" title="git" detail={git} />
      </Group>
      {children}
      <Note>
        Chef reuses the accounts these command-line tools are signed in to on the server. You can
        run the sign-in from a mission’s terminal.
      </Note>
    </>
  );
}

export function ForgeView({
  label,
  cli,
  command,
  server,
  state,
  problem,
  refreshing = false,
  onRefresh,
  children,
}: {
  readonly label: string;
  readonly cli: string;
  readonly command: string;
  readonly server: string;
  readonly state: "checking" | "missing" | "signed-out" | "signed-in";
  readonly problem?: string | null;
  readonly refreshing?: boolean;
  readonly onRefresh: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <>
      <SectionHeader
        title={label}
        action={
          <Button label="Refresh" size="sm" tone="ghost" busy={refreshing} onPress={onRefresh} />
        }
      />
      {problem ? (
        <Problem message={problem} onRetry={onRefresh} />
      ) : (
        <Group>
          {state === "checking" ? (
            <Row title="Checking…" tone="dim" />
          ) : state === "missing" ? (
            <Row
              icon="terminal"
              title={`${cli} isn’t installed`}
              detail={`Install it on ${server} to use ${label}.`}
            />
          ) : state === "signed-out" ? (
            <Row icon="lock" title="Not signed in" detail={`Run ${command} on ${server}.`} />
          ) : (
            children
          )}
        </Group>
      )}
    </>
  );
}
