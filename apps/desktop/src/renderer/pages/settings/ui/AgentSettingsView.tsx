import { Button } from "@chef/ui/components/button";
import { FieldGroup } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Switch } from "@chef/ui/components/switch";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconBack } from "@pixilui/icons/react/back";
import { IconConnector } from "@pixilui/icons/react/connector";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { SettingsPage, SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

const backToAgents = (
  <Button
    variant="ghost"
    size="sm"
    render={<Link to="/settings/agents" aria-label="Back to agents" />}
    className="text-muted-foreground"
  >
    <IconBack aria-hidden="true" />
    Agents
  </Button>
);

export function AgentNotFound() {
  return (
    <SettingsPage back={backToAgents} title="Agent not found">
      <p role="alert" className="text-body text-muted-foreground">
        This agent was deleted or never existed. Find your agents in the list.
      </p>
    </SettingsPage>
  );
}

export function AgentSettingsView({
  agentId,
  name,
  title,
  saveStatus,
  avatar,
  fields,
  memory,
  deleteDialog,
  onDelete,
}: {
  agentId: string;
  name: string;
  title: string;
  saveStatus: string;
  avatar: ReactNode;
  fields: ReactNode;
  memory: ReactNode;
  deleteDialog?: ReactNode;
  onDelete(): void;
}) {
  return (
    <SettingsPage
      back={backToAgents}
      eyebrow="Agents"
      title={name}
      description={
        <>
          {title}
          <span role="status" className="block text-caption">
            {saveStatus}
          </span>
        </>
      }
      icon={avatar}
      actions={
        <Button
          variant="outline"
          size="sm"
          render={<Link to="/agents/$agentId" params={{ agentId }} />}
        >
          <IconArrowUpRight aria-hidden="true" />
          Open agent
        </Button>
      }
    >
      <form
        noValidate
        aria-label={`${name} settings`}
        className="flex flex-col gap-10"
        onSubmit={(event) => event.preventDefault()}
      >
        {fields}
      </form>
      {memory}
      <SettingsSection title="Delete agent">
        <SettingsCard>
          <SettingsRow
            icon={<IconDelete />}
            title={`Delete ${name}`}
            description="It can no longer be mentioned or asked for help. Its replies stay in your missions."
          >
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="shrink-0"
              onClick={onDelete}
            >
              Delete agent
            </Button>
          </SettingsRow>
        </SettingsCard>
        {deleteDialog}
      </SettingsSection>
    </SettingsPage>
  );
}

export function ProfileSectionView({
  avatarPicker,
  children,
}: {
  avatarPicker: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsSection
      title="Profile"
      description="How the agent shows up in missions and to the other agents."
    >
      <SettingsCard className="p-4">
        <div className="flex flex-col gap-6">
          {avatarPicker}
          <FieldGroup>{children}</FieldGroup>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}

export function InstructionsSectionView({ children }: { children: ReactNode }) {
  return (
    <SettingsSection
      title="Instructions"
      description="Added to the agent’s system prompt for every message it answers."
    >
      {children}
    </SettingsSection>
  );
}

export function ModelSectionView({ children }: { children: ReactNode }) {
  return (
    <SettingsSection
      title="Model"
      description="Default follows Pi’s default model and effort, set in Settings › Models."
    >
      <SettingsCard>{children}</SettingsCard>
    </SettingsSection>
  );
}

export function ApprovalsSectionView({
  alwaysAsk,
  disabled,
  onAlwaysAskChange,
}: {
  alwaysAsk: boolean;
  disabled: boolean;
  onAlwaysAskChange(alwaysAsk: boolean): void;
}) {
  return (
    <SettingsSection title="Approvals">
      <SettingsCard>
        <SettingsRow
          icon={<IconGuardrail />}
          title={<label htmlFor="agent-always-ask">Always ask before acting</label>}
          description={
            <span id="agent-always-ask-hint">
              Asks you before every command, file edit or agent change, even when the mission
              approves automatically.
            </span>
          }
        >
          <Switch
            id="agent-always-ask"
            checked={alwaysAsk}
            disabled={disabled}
            aria-describedby="agent-always-ask-hint"
            onCheckedChange={(checked) => onAlwaysAskChange(checked)}
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}

const note = "text-body text-muted-foreground";

export function AvailabilitySectionView({
  empty,
  children,
}: {
  empty: boolean;
  children?: ReactNode;
}) {
  return (
    <SettingsSection
      title="Where it works"
      description="The projects whose missions can mention this agent. With every project checked, it also works in projects you add later and in missions outside projects. With none checked, it works only outside projects."
    >
      {empty ? (
        <p className={note}>No projects yet. Add one in Settings › Projects.</p>
      ) : (
        <SettingsCard>{children}</SettingsCard>
      )}
    </SettingsSection>
  );
}

export function SkillsSectionView({
  state,
  children,
}: {
  state: "loading" | "error" | "empty" | "ready";
  children?: ReactNode;
}) {
  return (
    <SettingsSection
      title="Skills"
      description="Instructions the agent loads when a task needs them. With every skill checked, the agent also gets ones you add later."
      action={
        <Button variant="ghost" size="sm" render={<Link to="/marketplace/skills" />}>
          Browse skills
        </Button>
      }
    >
      {state === "loading" ? (
        <SettingsCard aria-busy="true" aria-label="Loading skills" className="p-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-3 h-4 w-56" />
        </SettingsCard>
      ) : state === "error" ? (
        children
      ) : state === "empty" ? (
        <p className={note}>No skills yet. Add one from the Marketplace.</p>
      ) : (
        <SettingsCard>{children}</SettingsCard>
      )}
    </SettingsSection>
  );
}

export function ConnectorsSectionView({
  empty,
  children,
}: {
  empty: boolean;
  children?: ReactNode;
}) {
  return (
    <SettingsSection
      title="Connectors"
      description="The connectors whose tools this agent can use. Missions with no agent use every connector that’s turned on."
    >
      <SettingsCard>
        {empty ? (
          <SettingsRow
            icon={<IconConnector />}
            title="No connectors yet"
            description="Add one in Marketplace › Connectors to give agents tools like a browser or an issue tracker."
          />
        ) : (
          children
        )}
      </SettingsCard>
    </SettingsSection>
  );
}
