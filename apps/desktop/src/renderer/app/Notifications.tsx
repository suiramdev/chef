import {
  attentionBodies,
  attentionLog,
  attentionSignals,
  latestWakeUps,
  type AttentionLog,
} from "@chef/client-runtime/attention";
import { missionActivityStatuses } from "@chef/domain";
import { useLocation, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useDesktopState } from "../shared/api";
import { useNotificationSettings } from "../shared/model";

const missionPath = /^\/missions\/([^/]+)/;

export function Notifications() {
  const { view } = useDesktopState();
  const { enabled } = useNotificationSettings();
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const openMission = useRef<string | null>(null);
  const log = useRef<AttentionLog | undefined>(undefined);

  openMission.current = missionPath.exec(pathname)?.[1] ?? null;

  useEffect(() => {
    const unsubscribe = window.chef.onNotificationClick((missionId) => {
      void router.navigate({ to: "/missions/$missionId", params: { missionId } });
    });

    return unsubscribe;
  }, [router]);

  useEffect(() => {
    if (view.status !== "ready") return;

    const { missions, threads, projects } = view.snapshot;
    const statuses = missionActivityStatuses(view.snapshot.activity);
    const watching = document.hasFocus() ? openMission.current : null;
    const wakeUps = latestWakeUps(view.snapshot.pullRequestWatches);
    const signals = attentionSignals(log.current, missions, threads, statuses, watching, wakeUps);

    log.current = attentionLog(missions, statuses, wakeUps);

    if (!enabled) return;

    for (const { missionId, reason, body } of signals) {
      const mission = missions.find((entry) => entry.id === missionId);

      if (!mission) continue;
      const project = projects.find((entry) => entry.id === mission.projectId);
      const title = project ? `${project.name} · ${mission.name}` : mission.name;

      window.chef.notify({ missionId, title, body: body ?? attentionBodies[reason] });
    }
  }, [view, enabled]);

  return null;
}
