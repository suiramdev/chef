import { isInstalled } from "@chef/client-runtime/provider-setup";
import type { AgentAccountProvider } from "@chef/domain";
import { useState } from "react";

import { useEnvironmentStore } from "../../../shared/model";
import { ConfirmDialog } from "./ConfirmDialog";
import { CustomAgentDialog } from "./CustomAgentDialog";
import { CustomAgentRow, CustomAgentsView } from "./CustomAgentsView";

type AgentDialog =
  | { kind: "add" }
  | { kind: "edit"; provider: AgentAccountProvider }
  | { kind: "remove"; provider: AgentAccountProvider };

export function CustomAgents({
  agentAccountId,
  providers,
}: {
  agentAccountId: string;
  providers: ReadonlyArray<AgentAccountProvider>;
}) {
  const changeProviders = useEnvironmentStore((state) => state.changeProviders);
  const load = useEnvironmentStore((state) => state.accountModels[agentAccountId]);
  const [dialog, setDialog] = useState<AgentDialog>();
  const close = () => setDialog(undefined);

  const stateOf = (provider: AgentAccountProvider) => {
    if (!isInstalled(provider)) return "missing";

    if (load?.models?.models.some(({ id }) => id.startsWith(`${provider.id}/`))) return "ready";

    if (load?.loading) return "starting";

    return load?.models?.status === "available" ? "failed" : "ready";
  };

  return (
    <CustomAgentsView
      onAdd={() => setDialog({ kind: "add" })}
      dialogs={
        <>
          {dialog && dialog.kind !== "remove" && (
            <CustomAgentDialog
              agentAccountId={agentAccountId}
              provider={dialog.kind === "edit" ? dialog.provider : undefined}
              onClose={close}
            />
          )}
          {dialog?.kind === "remove" && (
            <ConfirmDialog
              open
              onOpenChange={(open) => !open && close()}
              title={`Remove ${dialog.provider.name}?`}
              description="Chef stops using it. The agent itself stays on your computer."
              action="Remove agent"
              destructive
              confirm={() =>
                changeProviders({
                  type: "remove-custom-agent",
                  agentAccountId,
                  providerId: dialog.provider.id,
                })
              }
            />
          )}
        </>
      }
    >
      {providers.flatMap((provider) =>
        provider.custom
          ? [
              <CustomAgentRow
                key={provider.id}
                name={provider.name}
                commandLine={[provider.custom.command, ...provider.custom.args].join(" ")}
                state={stateOf(provider)}
                onEdit={() => setDialog({ kind: "edit", provider })}
                onRemove={() => setDialog({ kind: "remove", provider })}
              />,
            ]
          : [],
      )}
    </CustomAgentsView>
  );
}
