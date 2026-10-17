import type { AgentAccount, AgentAccountUsage } from "@chef/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import { useEnvironmentStore } from "../../../shared/model";
import type { SubscriptionQuota } from "./quota";

const cliProbeInterval = 5 * 60_000;
const freshFor = 60_000;

type Load = { usage?: AgentAccountUsage; error?: string };

export function useSubscriptionQuotas(accounts: readonly AgentAccount[], connected: boolean) {
  const enabled = useMemo(() => accounts.filter((account) => account.enabled), [accounts]);
  const ids = enabled.map((account) => account.id).join(",");
  const signIns = useEnvironmentStore((state) =>
    enabled
      .map((account) => {
        const status = state.accountStatuses[account.id]?.status;

        return `${status?.authentication}:${status?.authKind}`;
      })
      .join(","),
  );

  const [loads, setLoads] = useState<Partial<Record<string, Load>>>({});
  const [loading, setLoading] = useState(false);
  const [readAt, setReadAt] = useState<number | undefined>(undefined);
  const run = useRef(0);

  const read = useCallback(() => {
    const current = ++run.current;
    const targets = ids === "" ? [] : ids.split(",");

    setLoading(targets.length > 0);
    void Promise.all(
      targets.map((id) =>
        desktop.agentAccountUsage(id).then(
          (usage): [string, Load] => [id, { usage }],
          (failure): [string, Load] => [id, { error: userMessage(failure) }],
        ),
      ),
    ).then((results) => {
      if (current !== run.current) return;
      setReadAt(Date.now());
      setLoads((previous) =>
        Object.fromEntries(
          results.map(([id, load]) => [
            id,
            load.error ? { usage: previous[id]?.usage, error: load.error } : load,
          ]),
        ),
      );

      setLoading(false);
    });
  }, [ids]);

  useEffect(() => {
    if (!connected) return;
    read();
    const timer = window.setInterval(read, cliProbeInterval);

    return () => {
      window.clearInterval(timer);
      run.current++;
    };
  }, [read, connected, signIns]);

  const revalidate = useCallback(() => {
    if (!connected || loading) return;
    if (readAt !== undefined && Date.now() - readAt < freshFor) return;
    read();
  }, [connected, loading, readAt, read]);

  const quotas: SubscriptionQuota[] = enabled.map((account) => ({
    account,
    usage: loads[account.id]?.usage,
    error: loads[account.id]?.error,
  }));

  return { quotas, loading, readAt, revalidate };
}
