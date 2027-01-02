import { useEffect } from "react";

import { useDesktopState } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";

export function useSetupProviders() {
  const { view } = useDesktopState();
  const agentAccountId =
    view.status === "ready" ? (view.snapshot.agentAccounts[0]?.id ?? null) : null;

  const load = useEnvironmentStore((state) =>
    agentAccountId ? state.accountProviders[agentAccountId] : undefined,
  );

  const loadProviders = useEnvironmentStore((state) => state.loadAccountProviders);

  useEffect(() => {
    if (agentAccountId) loadProviders(agentAccountId);
  }, [agentAccountId, loadProviders]);

  const providers = load?.providers?.providers;

  return {
    agentAccountId,
    providers,
    error: load?.error,
    connected:
      providers?.filter(({ configured, accounts }) => configured || (accounts?.length ?? 0) > 0) ??
      [],
  };
}
