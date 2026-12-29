import { fallbacksOf } from "@chef/client-runtime/model-accounts";
import type { AgentAccountSettings, ModelFallbacks } from "@chef/domain";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { QuotaPolicyView } from "./QuotaPolicyView";

export function QuotaPolicy({ settings }: { settings: AgentAccountSettings }) {
  const fallbacks = fallbacksOf(settings);

  const save = (change: Partial<ModelFallbacks>) =>
    void desktop
      .request({
        type: "set-agent-account-fallbacks",
        agentAccountId: settings.agentAccountId,
        fallbacks: { ...fallbacks, ...change },
      })
      .catch((cause: unknown) => toast.error(userMessage(cause)));

  return (
    <QuotaPolicyView
      switchAccounts={fallbacks.switchAccounts}
      switchModels={fallbacks.switchModels}
      billedLast={fallbacks.billedLast}
      onChange={(policy, enabled) => save({ [policy]: enabled })}
    />
  );
}
