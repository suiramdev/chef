import type { Snapshot } from "@chef/protocol";

export interface MenuBarStatus {
  readonly summary: string;
  readonly waiting: boolean;
  readonly work: string | null;
}

const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

export function menuBarStatus({
  activity,
  chatActivity,
  sessions,
}: Pick<Snapshot, "activity" | "chatActivity" | "sessions">): MenuBarStatus {
  const agents = [...activity, ...chatActivity];
  const waiting = agents.filter(({ status }) => status === "awaiting-approval").length;
  const running = agents.length - waiting;
  const terminals = sessions.filter(
    (session) => session.kind === "terminal" && session.status === "running",
  ).length;

  const summary =
    running > 0
      ? `${counted(running, "agent")} running${waiting > 0 ? `, ${waiting} waiting for you` : ""}`
      : waiting > 0
        ? `${counted(waiting, "agent")} waiting for you`
        : "No agents running";

  const work = [
    ...(agents.length > 0 ? [counted(agents.length, "active agent")] : []),
    ...(terminals > 0 ? [counted(terminals, "open terminal")] : []),
  ];

  return { summary, waiting: waiting > 0, work: work.length > 0 ? work.join(" and ") : null };
}
