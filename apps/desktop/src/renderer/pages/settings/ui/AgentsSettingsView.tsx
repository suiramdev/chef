import { Button } from "@chef/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { Link } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";

import { CopyAgentItemView } from "../../../widgets/agent-form";
import {
  SettingsPage,
  SettingsRow,
  SettingsRowChevron,
  SettingsCard,
  settingsLinkRow,
} from "./SettingsLayout";

export function AddAgentButton(props: ComponentProps<typeof Button>) {
  return (
    <Button type="button" size="sm" {...props}>
      <IconAdd aria-hidden="true" />
      Add agent
    </Button>
  );
}

export function NoAgents({ addAgent }: { addAgent: ReactNode }) {
  return (
    <div className="rounded-control border border-dashed">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconAgent />
          </EmptyMedia>
          <EmptyTitle>No agents yet</EmptyTitle>
          <EmptyDescription>
            Add an agent with its own instructions, model and skills, then mention it in a mission.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{addAgent}</EmptyContent>
      </Empty>
    </div>
  );
}

export function AgentRow({
  agentId,
  name,
  title,
  skills,
  alwaysAsks,
  avatar,
  copyBlocker,
  onCopy,
  onDelete,
}: {
  agentId: string;
  name: string;
  title: string;
  skills: string;
  alwaysAsks: boolean;
  avatar: ReactNode;
  copyBlocker?: string;
  onCopy(): void;
  onDelete(): void;
}) {
  const summaryId = `agent-${agentId}-summary`;

  return (
    <li>
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <Link
              to="/settings/agents/$agentId"
              params={{ agentId }}
              aria-label={name}
              aria-describedby={summaryId}
              className={`${settingsLinkRow} data-popup-open:bg-hover`}
            />
          }
        >
          <SettingsRow
            icon={avatar}
            title={name}
            description={
              <span id={summaryId} className="break-words">
                {title} · {skills}
                {alwaysAsks ? " · Always asks" : ""}
              </span>
            }
          >
            <SettingsRowChevron />
          </SettingsRow>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem render={<Link to="/settings/agents/$agentId" params={{ agentId }} />}>
            <IconEqualizer aria-hidden="true" />
            Edit agent
          </ContextMenuItem>
          <CopyAgentItemView Item={ContextMenuItem} blocker={copyBlocker} onCopy={onCopy} />
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={onDelete}>
            <IconDelete aria-hidden="true" />
            Delete agent
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </li>
  );
}

export function AgentListView({ children }: { children: ReactNode }) {
  return <SettingsCard render={<ul aria-label="Agents" />}>{children}</SettingsCard>;
}

export function AgentsSettingsView({
  addAgent,
  children,
}: {
  addAgent?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      eyebrow="Agents"
      title="Agents"
      description="Specialists you mention with @ in a mission."
      actions={addAgent}
    >
      {children}
    </SettingsPage>
  );
}
