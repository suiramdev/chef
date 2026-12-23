import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { useState } from "react";
import { toast } from "sonner";

import { CommandError } from "../../../shared/ui/command-error";
import { useServers } from "../model/servers";
import { useJoinedTeam } from "../model/team";
import { AddServerDialog } from "./AddServerDialog";
import { Mono } from "./device-parts";
import { ServerRow } from "./ServerRow";
import { SettingsPage, SettingsSection, SettingsCard } from "./SettingsLayout";

const description =
  "Machines running the Chef daemon. Chef connects to all of them at once, and their missions share the sidebar.";

export function ServersSettings() {
  const load = useServers();
  const joined = useJoinedTeam();
  const [adding, setAdding] = useState(false);

  return (
    <SettingsPage eyebrow="Preferences" title="Servers" description={description}>
      <SettingsSection
        title="Servers in Chef"
        description="This computer runs its own server. Add another with a code from chef-daemon pair."
        action={
          <Button type="button" onClick={() => setAdding(true)}>
            <IconPlusMedium data-icon="inline-start" aria-hidden="true" />
            Add server
          </Button>
        }
      >
        {load.status === "loading" ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Spinner aria-hidden />
            Loading servers…
          </div>
        ) : load.status === "failed" ? (
          <CommandError message={load.message} />
        ) : (
          <SettingsCard render={<ul aria-label="Servers" />}>
            {load.servers.map((server) => (
              <ServerRow key={server.id} server={server} joined={joined} />
            ))}
          </SettingsCard>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Projects, agents, skills, connectors, models and devices in Settings belong to This
          computer. A mission always stays on the server it started on. To add a server without a
          desktop app, run <Mono>chef-daemon pair</Mono> on it.
        </p>
        {joined && (
          <p className="mt-2 text-xs text-muted-foreground">
            A server linked to {joined.session.team.name} lets its members connect. They can’t open
            anything on it yet: sharing Missions isn’t available.
          </p>
        )}
      </SettingsSection>
      <AddServerDialog
        open={adding}
        onOpenChange={setAdding}
        onAdded={(server) => toast.success(`${server.name} added`)}
      />
    </SettingsPage>
  );
}
