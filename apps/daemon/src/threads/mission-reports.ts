import type { Database } from "@chef/database";
import {
  type Author,
  type MissionReport,
  type MissionReportKind,
  missionReportDetailLimit,
  missionReportLimit,
  missionWaitingReportMs,
  type ReportedMission,
} from "@chef/domain";
import { Option, Schema } from "effect";

import type { ApprovalAsk } from "./approvals/approval-broker";

export interface ReportTiming {
  readonly groupingMs: number;
  readonly waitingMs: number;
}

export const defaultReportTiming: ReportTiming = {
  groupingMs: 3000,
  waitingMs: missionWaitingReportMs,
};

const groupingCap = 4;

const outcomesLimit = 24_000;

export const chefAuthor: Author = { type: "chef" };

const outcomes: Record<MissionReportKind, string> = {
  done: "done",
  failed: "failed",
  waiting: "waiting on the user",
};

const clipped = (text: string): string =>
  text.length > missionReportDetailLimit
    ? `${text.slice(0, missionReportDetailLimit - 20)}\n\n(Report cut short.)`
    : text;

export function reportDetail(text: string | null | undefined): string | null {
  const trimmed = text?.trim();

  return trimmed ? clipped(trimmed) : null;
}

const AskInput = Schema.fromJsonString(
  Schema.Struct({
    command: Schema.optional(Schema.String),
    path: Schema.optional(Schema.String),
    file_path: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
  }),
);

const decodeAsk = Schema.decodeUnknownOption(AskInput);

export function waitingDetail(ask: ApprovalAsk, waitedMs: number): string {
  const minutes = Math.max(1, Math.round(waitedMs / 60_000));
  const waited = `It has waited ${minutes} ${minutes === 1 ? "minute" : "minutes"} for the user`;

  if (ask.questions?.length)
    return clipped(
      `${waited} to answer: ${ask.questions.map((question) => question.question).join(" / ")}`,
    );

  if (ask.credentials)
    return clipped(
      `${waited} to enter ${ask.credentials.fields.map(({ label }) => label).join(" and ")} in the secure form in the mission. Never take a credential from the chat.`,
    );

  const input = Option.getOrUndefined(decodeAsk(ask.input));
  const target = input?.command ?? input?.path ?? input?.file_path ?? input?.url;

  return clipped(
    `${waited} to approve ${ask.toolName}${target ? `: ${target}` : ""}${ask.reason ? ` (${ask.reason})` : ""}.`,
  );
}

const reportSections = (reports: ReadonlyArray<MissionReport>): string[] =>
  reports.map(
    (report) =>
      `## Mission ${JSON.stringify(report.missionName)} (id ${report.missionId}): ${outcomes[report.kind]}\n\n${report.detail ?? "(No details.)"}`,
  );

export function reportsPrompt(reports: ReadonlyArray<MissionReport>): string {
  return [
    `Chef reports on ${reports.length === 1 ? "a mission" : "missions"} you started for another agent. This message comes from Chef, not from the user, who already has each result in its mission's conversation. Do the follow-up work this calls for, if any, then end your turn. You can't message the user in this turn.`,
    ...reportSections(reports),
  ].join("\n\n");
}

export function outcomesPrompt(reports: ReadonlyArray<MissionReport>): string {
  return [
    "From Chef, not from the user: the latest outcome of missions you own, which the user already has in each mission's conversation. Use it to answer the user when they ask; otherwise don't bring it up.",
    ...reportSections(reports),
  ].join("\n\n");
}

export const reportedMissions = (reports: ReadonlyArray<MissionReport>): ReportedMission[] =>
  reports.map((report) => ({
    reportId: report.id,
    missionId: report.missionId,
    name: report.missionName,
    kind: report.kind,
  }));

export class MissionReports {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private closed = false;

  constructor(
    private readonly database: Pick<Database, "recordMissionReport" | "undeliveredReports">,
    private readonly deliver: (botId: string) => void,
    readonly timing: ReportTiming = defaultReportTiming,
  ) {}

  async report(report: {
    readonly missionId: string;
    readonly source: string;
    readonly kind: MissionReportKind;
    readonly detail: string | null;
  }): Promise<void> {
    for (const botId of await this.database.recordMissionReport(report))
      this.schedule(botId, this.timing.groupingMs);
  }

  async recover(): Promise<void> {
    for (const botId of new Set(
      (await this.database.undeliveredReports({ wakes: true })).map((report) => report.botId),
    ))
      this.schedule(botId, 0);
  }

  async ready(botId: string): Promise<ReadonlyArray<MissionReport>> {
    const reports = await this.database.undeliveredReports({ wakes: true, botId });

    if (reports.length === 0) return [];
    const times = reports.map((report) => Date.parse(report.createdAt));
    const due = Math.min(
      Math.max(...times) + this.timing.groupingMs,
      Math.min(...times) + this.timing.groupingMs * groupingCap,
    );

    const wait = due - Date.now();

    if (wait > 0) {
      this.schedule(botId, wait);

      return [];
    }

    return reports.slice(0, missionReportLimit);
  }

  async latest(
    botId: string,
    waitingMissions: ReadonlySet<string>,
  ): Promise<ReadonlyArray<MissionReport>> {
    let length = 0;

    return (await this.database.undeliveredReports({ wakes: false, botId }))
      .filter((report) => report.kind !== "waiting" || waitingMissions.has(report.missionId))
      .toReversed()
      .slice(0, missionReportLimit)
      .filter((report, index) => {
        length += report.detail?.length ?? 0;

        return index === 0 || length <= outcomesLimit;
      });
  }

  private schedule(botId: string, delay: number): void {
    if (this.closed || this.timers.has(botId)) return;
    const timer = setTimeout(() => {
      this.timers.delete(botId);

      if (!this.closed) this.deliver(botId);
    }, delay);

    this.timers.set(botId, timer);
  }

  close(): void {
    this.closed = true;

    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }
}
