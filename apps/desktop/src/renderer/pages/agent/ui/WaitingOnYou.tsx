import type { Bot, Mission, WaitingApproval } from "@chef/domain";
import { useMemo, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { useKeepsTab } from "../../../shared/model";
import { ApprovalRequest } from "../../../widgets/chat-transcript";
import { WaitingMissionView, WaitingOnYouView } from "./WaitingOnYouView";

type Waiting = { mission: Mission; approvals: ReadonlyArray<WaitingApproval> };

const needs = (approvals: ReadonlyArray<WaitingApproval>) => {
  const questions = approvals.filter((approval) => approval.questions?.length).length;
  const credentials = approvals.filter((approval) => approval.credentials).length;
  const decisions = approvals.length - questions - credentials;

  const needed = [
    decisions > 0 && `${decisions} ${decisions === 1 ? "approval" : "approvals"}`,
    questions > 0 && `${questions} ${questions === 1 ? "question" : "questions"}`,
    credentials > 0 && `${credentials} ${credentials === 1 ? "credential" : "credentials"}`,
  ].filter((part) => part !== false);

  return new Intl.ListFormat("en").format(needed);
};

export function WaitingOnYou({ agent }: { agent: Bot }) {
  const { view } = useDesktopState();
  const [open, setOpen] = useState(true);
  const waiting = useMemo((): ReadonlyArray<Waiting> => {
    if (view.status !== "ready") return [];

    return view.snapshot.missions.flatMap((mission) => {
      if (mission.ownerBotId !== agent.id) return [];
      const approvals = view.snapshot.waitingApprovals
        .filter((approval) => approval.missionId === mission.id)
        .toSorted((left, right) => left.requestedAt.localeCompare(right.requestedAt));

      return approvals.length ? [{ mission, approvals }] : [];
    });
  }, [view, agent.id]);

  useKeepsTab("waiting", waiting.length > 0);

  if (waiting.length === 0) return null;
  const count = `${waiting.length} ${waiting.length === 1 ? "mission" : "missions"}`;

  return (
    <WaitingOnYouView count={count} open={open} onOpenChange={setOpen}>
      {waiting.map(({ mission, approvals }) => (
        <WaitingMissionView
          key={mission.id}
          missionId={mission.id}
          name={mission.name}
          needs={needs(approvals)}
        >
          {approvals.map((approval) => (
            <ApprovalRequest
              key={approval.approvalId}
              missionId={approval.missionId}
              threadId={approval.threadId}
              approval={approval}
            />
          ))}
        </WaitingMissionView>
      ))}
    </WaitingOnYouView>
  );
}
