import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useDesktopState } from "../shared/api";
import {
  activityLog,
  playUpdateSound,
  receivedUpdates,
  type ActivityLog,
} from "../shared/lib/sound";

const missionPath = /^\/missions\/([^/]+)/;

export function UpdateSounds() {
  const { view } = useDesktopState();
  const pathname = useLocation({ select: (location) => location.pathname });
  const openMission = useRef<string | null>(null);
  const log = useRef<ActivityLog | undefined>(undefined);

  openMission.current = missionPath.exec(pathname)?.[1] ?? null;

  useEffect(() => {
    if (view.status !== "ready") return;

    const { missions, threads } = view.snapshot;
    const watching = document.hasFocus() ? openMission.current : null;
    const updates = receivedUpdates(log.current, missions, threads, watching);

    log.current = activityLog(missions);

    if (updates.length > 0) playUpdateSound();
  }, [view]);

  return null;
}
