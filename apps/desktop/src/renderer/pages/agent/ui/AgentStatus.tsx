import { formatDuration } from "@chef/client-runtime/agent-trace";
import type { Bot } from "@chef/domain";
import { useEffect, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { agentWork } from "../model/agent-work";
import { AgentMissionRow } from "./AgentSidebarView";
import { AgentStatusView, ElapsedView } from "./AgentStatusView";

const minute = 60_000;

const elapsedLabel = (elapsed: number) =>
  elapsed < minute
    ? `${(Math.floor(elapsed / 100) / 10).toFixed(1)}s`
    : formatDuration(Math.floor(elapsed / 1000));

function Elapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  const elapsed = Math.max(0, now - startedAt);
  const interval = elapsed < minute ? 100 : 1000;

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), interval);

    return () => clearInterval(tick);
  }, [interval]);

  return <ElapsedView time={elapsedLabel(elapsed)} />;
}

export function AgentStatus({ agent }: { agent: Bot }) {
  const { view, connectionLost } = useDesktopState();
  const [open, setOpen] = useState(false);

  if (view.status !== "ready" || connectionLost || agent.archivedAt !== null) return null;
  const { projects } = view.snapshot;
  const { working, startedAt, missions } = agentWork(view.snapshot, agent.id);

  return (
    <AgentStatusView
      name={agent.name}
      working={working}
      elapsed={
        startedAt === undefined ? undefined : <Elapsed key={startedAt} startedAt={startedAt} />
      }
      open={open}
      onOpenChange={setOpen}
    >
      {missions.length > 0
        ? missions.map((mission) => (
            <AgentMissionRow
              key={mission.id}
              missionId={mission.id}
              name={mission.name}
              project={projects.find((item) => item.id === mission.projectId)?.name}
              status="In progress"
              finished=""
              onOpen={() => setOpen(false)}
            />
          ))
        : undefined}
    </AgentStatusView>
  );
}
