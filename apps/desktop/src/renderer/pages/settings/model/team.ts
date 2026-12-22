import { useCallback, useEffect, useState } from "react";

import { team, type TeamMembership, userMessage } from "../../../shared/api";

export type TeamLoad =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly membership: TeamMembership | null };

export function useTeam(): { load: TeamLoad; refresh(): Promise<void> } {
  const [load, setLoad] = useState<TeamLoad>({ status: "loading" });

  const refresh = useCallback(
    () =>
      team.refresh().then(
        (membership) => setLoad({ status: "ready", membership }),
        (cause: unknown) => setLoad({ status: "failed", message: userMessage(cause) }),
      ),
    [],
  );

  useEffect(() => {
    let active = true;
    const show = (membership: TeamMembership | null) => {
      if (active) setLoad({ status: "ready", membership });
    };

    const unsubscribe = team.onChange(show);

    void team
      .membership()
      .then((membership) => {
        show(membership);

        return team.refresh();
      })
      .then(show)
      .catch((cause: unknown) => {
        if (active) setLoad({ status: "failed", message: userMessage(cause) });
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return { load, refresh };
}

export const roleLabels = { admin: "Admin", member: "Member" } as const;
