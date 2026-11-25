import type { AgentModelControl } from "../../../features/manage-agent";
import { ModelSelector } from "../../../features/select-model";
import { useDesktopState } from "../../../shared/api";

export function usePiAccountId() {
  const { view } = useDesktopState();

  return view.status === "ready"
    ? (view.snapshot.agentAccounts.find((account) => account.harnessId === "pi")?.id ?? null)
    : null;
}

function AgentModel({ model, onModelChange, disabled }: Parameters<AgentModelControl>[0]) {
  const accountId = usePiAccountId();

  return (
    <ModelSelector
      value={accountId ? { agentAccountId: accountId, model } : null}
      onValueChange={(choice) => onModelChange(choice.model)}
      placeholder="Pi account unavailable"
      disabled={disabled || accountId === null}
      triggerProps={{ "aria-labelledby": "agent-model-label" }}
    />
  );
}

export const agentModelControl: AgentModelControl = ({ model, onModelChange, disabled }) => (
  <AgentModel model={model} onModelChange={onModelChange} disabled={disabled} />
);
