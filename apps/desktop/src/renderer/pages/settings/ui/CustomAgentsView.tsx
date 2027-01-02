import { Button } from "@chef/ui/components/button";
import { LoadingText } from "@chef/ui/components/spinner";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAdd } from "@pixilui/icons/react/add";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { Children, type ReactNode } from "react";

import { SettingsCard, SettingsRow, SettingsSection } from "./SettingsLayout";

export function CustomAgentsView({
  onAdd,
  dialogs,
  children,
}: {
  onAdd(): void;
  dialogs?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <SettingsSection
      title="Custom agents"
      description="Any agent that supports the Agent Client Protocol (ACP). Chef can't guarantee that they ask before every action, so it doesn't use them in read-only runs or untrusted projects."
      action={
        <Button type="button" variant="outline" size="sm" onClick={onAdd}>
          <IconAdd aria-hidden="true" data-icon="inline-start" />
          Add agent
        </Button>
      }
    >
      <SettingsCard>
        {Children.count(children) > 0 ? (
          children
        ) : (
          <p className="px-4 py-3 text-body text-muted-foreground">No custom agents yet.</p>
        )}
      </SettingsCard>
      {dialogs}
    </SettingsSection>
  );
}

const problems = {
  missing: "Chef can't find this command on the computer it runs on.",
  failed:
    "Chef couldn't start it. Check the command and arguments, and sign in to the agent in a terminal if it needs it.",
};

export function CustomAgentRow({
  name,
  commandLine,
  state,
  onEdit,
  onRemove,
}: {
  name: string;
  commandLine: string;
  state: "ready" | "starting" | "missing" | "failed";
  onEdit(): void;
  onRemove(): void;
}) {
  return (
    <SettingsRow
      icon={<IconTerminal />}
      title={name}
      description={
        <>
          <code className="break-all">{commandLine}</code>
          <p
            role="status"
            className={state === "missing" || state === "failed" ? "text-destructive" : undefined}
          >
            {state === "starting" && <LoadingText>Starting it to read its models…</LoadingText>}
            {(state === "missing" || state === "failed") && problems[state]}
          </p>
        </>
      }
    >
      <WithTooltip label={`Edit ${name}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit ${name}`}
          onClick={onEdit}
        >
          <IconEdit aria-hidden="true" />
        </Button>
      </WithTooltip>
      <WithTooltip label={`Remove ${name}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
        >
          <IconDelete aria-hidden="true" />
        </Button>
      </WithTooltip>
    </SettingsRow>
  );
}
