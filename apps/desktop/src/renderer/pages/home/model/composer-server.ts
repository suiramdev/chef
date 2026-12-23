import { useLocation } from "@tanstack/react-router";
import { useState } from "react";

import { localServerId, useDesktopState } from "../../../shared/api";
import { useDestination } from "./destination";

export type ComposerServer = ReturnType<typeof useComposerServer>;

export function useComposerServer(initialProjectId: string | null | undefined) {
  const { servers } = useDesktopState();
  const { destination, remember } = useDestination();
  const [held, setHeld] = useState<string>();
  const seed = useLocation({
    select: ({ state }) =>
      state.newMissionPrompt !== undefined || state.newMissionDraftId !== undefined
        ? state.__TSR_key
        : undefined,
  });

  const [seeded, setSeeded] = useState(seed);

  if (seed !== seeded) {
    setSeeded(seed);

    if (seed !== undefined) setHeld(undefined);
  }

  const wanted = held ?? (initialProjectId === undefined ? destination.serverId : localServerId);
  const server =
    servers.find(
      ({ info, snapshot }) =>
        info.id === wanted &&
        snapshot !== null &&
        (held !== undefined || info.status === "connected"),
    ) ?? null;

  const serverId = server?.info.id ?? localServerId;

  return {
    server,
    choices: servers.filter(({ info }) => info.status !== "off"),
    lastProjectId: destination.projects[serverId],
    hold: () => setHeld(serverId),
    pick: (id: string) => {
      setHeld(id);
      remember(id);
    },
    rememberProject: (projectId: string | null) => remember(serverId, projectId),
  };
}
