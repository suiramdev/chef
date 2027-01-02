import type { AgentAccountProvider } from "@chef/domain";
import { useState } from "react";

import { userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import { CustomAgentDialogView } from "./CustomAgentDialogView";

export function CustomAgentDialog({
  agentAccountId,
  provider,
  onClose,
}: {
  agentAccountId: string;
  provider: AgentAccountProvider | undefined;
  onClose(): void;
}) {
  const changeProviders = useEnvironmentStore((state) => state.changeProviders);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (agent: { name: string; command: string; args: ReadonlyArray<string> }) => {
    setPending(true);
    setProblem(null);

    try {
      await changeProviders({
        type: "save-custom-agent",
        agentAccountId,
        providerId: provider?.id,
        ...agent,
      });

      onClose();
    } catch (cause) {
      setProblem(userMessage(cause));
      setPending(false);
    }
  };

  return (
    <CustomAgentDialogView
      editing={provider !== undefined}
      initialName={provider?.name ?? ""}
      initialCommand={provider?.custom?.command ?? ""}
      initialArgs={provider?.custom?.args.join("\n") ?? ""}
      pending={pending}
      problem={problem}
      onSave={(agent) => void save(agent)}
      onClose={onClose}
    />
  );
}
