import type { Bot, Mission, WaitingApproval } from "@chef/domain";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { Link } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { ApprovalRequest } from "../../../widgets/chat-transcript";

type Waiting = { mission: Mission; approvals: ReadonlyArray<WaitingApproval> };

const needs = (approvals: ReadonlyArray<WaitingApproval>) => {
  const questions = approvals.filter((approval) => approval.questions?.length).length;
  const decisions = approvals.length - questions;

  return [
    decisions > 0 && `${decisions} ${decisions === 1 ? "approval" : "approvals"}`,
    questions > 0 && `${questions} ${questions === 1 ? "question" : "questions"}`,
  ]
    .filter(Boolean)
    .join(" and ");
};

export function WaitingOnYou({ agent }: { agent: Bot }) {
  const { view } = useDesktopState();
  const id = useId();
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

  if (waiting.length === 0) return null;
  const count = `${waiting.length} ${waiting.length === 1 ? "mission" : "missions"}`;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={<section aria-labelledby={`${id}-title`} />}
      className="mx-6 mb-2 rounded-2xl border border-border/80 bg-muted/40 dark:border-border dark:bg-input/10"
    >
      <CollapsibleTrigger
        render={
          <button
            type="button"
            className="flex w-full min-w-0 items-center gap-1.5 rounded-2xl px-2.5 py-1.5 text-left text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <IconHourglass aria-hidden="true" className="size-3.5 shrink-0" />
        <span id={`${id}-title`} className="min-w-0 flex-1 truncate">
          Waiting on you
        </span>
        <span className="shrink-0">{count}</span>
        <IconForward aria-hidden="true" className="size-4 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ScrollArea className="flex max-h-80 flex-col">
          <ul className="flex flex-col gap-3 border-t border-border/80 p-2.5 dark:border-border">
            {waiting.map(({ mission, approvals }) => (
              <li
                key={mission.id}
                aria-label={`${mission.name} waits on you`}
                className="flex flex-col gap-2"
              >
                <p className="flex min-w-0 items-center gap-2 text-sm">
                  <IconGitFork aria-hidden="true" className="size-4 shrink-0" />
                  <Link
                    to="/missions/$missionId"
                    params={{ missionId: mission.id }}
                    className="min-w-0 truncate font-medium underline-offset-4 hover:underline"
                  >
                    {mission.name}
                  </Link>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    needs {needs(approvals)}
                  </span>
                </p>
                {approvals.map((approval) => (
                  <ApprovalRequest
                    key={approval.approvalId}
                    missionId={approval.missionId}
                    threadId={approval.threadId}
                    approval={approval}
                  />
                ))}
              </li>
            ))}
          </ul>
        </ScrollArea>
      </CollapsibleContent>
    </Collapsible>
  );
}
