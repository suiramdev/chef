import type { TeamLink } from "@chef/protocol";
import { useCallback, useEffect, useState } from "react";

import { type ServerInfo, team, type TeamMembership, userMessage } from "../../../shared/api";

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

export function useJoinedTeam(): TeamMembership | null {
  const [membership, setMembership] = useState<TeamMembership | null>(null);

  useEffect(() => {
    let active = true;
    const show = (next: TeamMembership | null) => {
      if (active) setMembership(next);
    };

    const unsubscribe = team.onChange(show);

    void team.membership().then(show, () => show(null));

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return membership;
}

export function useTeamLink({ id, status, linksTeams }: ServerInfo): {
  link: TeamLink | null | undefined;
  setLink(link: TeamLink | null): void;
} {
  const [link, setLink] = useState<TeamLink | null>();
  const readable = status === "connected" && linksTeams;

  useEffect(() => {
    if (!readable) return;
    let active = true;

    void team.linkOf(id).then(
      (current) => {
        if (active) setLink(current);
      },
      () => {
        if (active) setLink(undefined);
      },
    );

    return () => {
      active = false;
    };
  }, [id, readable]);

  return { link: readable ? link : undefined, setLink };
}
