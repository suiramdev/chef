import type { AgentCredential } from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { useState } from "react";

import { desktop, localServerId, useDesktopState } from "../../../shared/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { CredentialDialog } from "./CredentialDialog";
import {
  CredentialHoldersView,
  CredentialListView,
  CredentialRow,
  CredentialsSettingsView,
  NoCredentials,
} from "./CredentialsSettingsView";
import { SettingsSection } from "./SettingsLayout";

const unownedMissions = "missions with no agent";

function holdersText(agents: ReadonlyArray<string>, unowned: boolean): string {
  const [only] = agents;

  if (only === undefined) return `Only ${unownedMissions}`;
  if (agents.length === 1)
    return unowned ? `Shared with ${only} and ${unownedMissions}` : `Only ${only}`;

  return `Shared with ${agents.length} agents${unowned ? ` and ${unownedMissions}` : ""}`;
}

function CredentialHolders({
  credential: { holderIds },
  snapshot: { bots },
}: {
  credential: AgentCredential;
  snapshot: Snapshot;
}) {
  const all = holderIds.includes("all");
  const unowned = all || holderIds.includes("assistant");
  const agents = bots.flatMap(({ id, name, archivedAt }) =>
    holderIds.includes(id) || (all && archivedAt === null) ? [name] : [],
  );

  const names = unowned ? ["No agent", ...agents] : agents;

  return (
    <CredentialHoldersView
      text={all ? "Shared with all agents" : holdersText(agents, unowned)}
      names={names.length === 1 && !all ? null : names.join(", ")}
    />
  );
}

function CredentialList({
  label,
  snapshot,
  onEdit,
  onDelete,
}: {
  label: string;
  snapshot: Snapshot;
  onEdit(credential: AgentCredential): void;
  onDelete(credential: AgentCredential): void;
}) {
  return (
    <CredentialListView label={label}>
      {(snapshot.credentials ?? []).map((credential) => (
        <CredentialRow
          key={credential.id}
          label={credential.label}
          name={credential.name}
          holders={<CredentialHolders credential={credential} snapshot={snapshot} />}
          onEdit={() => onEdit(credential)}
          onDelete={() => onDelete(credential)}
        />
      ))}
    </CredentialListView>
  );
}

export function CredentialsSettings() {
  const { view, servers } = useDesktopState();
  const [deleting, setDeleting] = useState<AgentCredential | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState<AgentCredential | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  if (view.status !== "ready") return null;

  const machines = [
    {
      id: localServerId,
      name: view.snapshot.machine.name,
      snapshot: view.snapshot,
      connected: true,
    },
    ...servers.flatMap(({ info, snapshot }) =>
      snapshot
        ? [{ id: info.id, name: info.name, snapshot, connected: info.status === "connected" }]
        : [],
    ),
  ];

  const places = machines.filter(({ snapshot }) => snapshot.credentials?.length);

  const edit = (credential: AgentCredential | null) => {
    setEditing(credential);
    setFormOpen(true);
  };

  const remove = (credential: AgentCredential) => {
    setDeleting(credential);
    setConfirming(true);
  };

  return (
    <CredentialsSettingsView
      onAdd={places.length > 0 ? () => edit(null) : undefined}
      dialogs={
        <>
          <CredentialDialog
            open={formOpen}
            onOpenChange={setFormOpen}
            credential={editing}
            machines={machines}
          />
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={`Delete ${deleting?.label ?? "this credential"}?`}
            description="Agents can’t use it from now on. To cut off access everywhere, also revoke it at the service it belongs to."
            action="Delete"
            destructive
            confirm={async () => {
              if (deleting)
                await desktop.request({ type: "delete-credential", credentialId: deleting.id });
            }}
          />
        </>
      }
    >
      {places.length === 0 ? (
        <NoCredentials onAdd={() => edit(null)} />
      ) : places.length === 1 && places[0]?.id === localServerId ? (
        <CredentialList
          label="Credentials"
          snapshot={view.snapshot}
          onEdit={edit}
          onDelete={remove}
        />
      ) : (
        places.map(({ id, name, snapshot }) => (
          <SettingsSection key={id} title={name}>
            <CredentialList
              label={`Credentials on ${name}`}
              snapshot={snapshot}
              onEdit={edit}
              onDelete={remove}
            />
          </SettingsSection>
        ))
      )}
    </CredentialsSettingsView>
  );
}
