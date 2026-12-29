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

export function reportsPrompt(reports: ReadonlyArray<MissionReport>): string {
  return [
    `Chef reports on ${reports.length === 1 ? "a mission" : "missions"} you own or started. This message comes from Chef, not from the user. Decide what the user needs to hear and tell them only that; end your turn without replying when nothing matters. The user answers a mission's approvals and questions from the Waiting on you list in this chat, or in the mission.`,
    ...reports.map(
      (report) =>
        `## Mission ${JSON.stringify(report.missionName)} (id ${report.missionId}): ${outcomes[report.kind]}\n\n${report.detail ?? "(No details.)"}`,
    ),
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
    const saved = await this.database.recordMissionReport(report);

    for (const botId of new Set(saved.map((item) => item.botId)))
      this.schedule(botId, this.timing.groupingMs);
  }

  async recover(): Promise<void> {
    for (const botId of new Set(
      (await this.database.undeliveredReports()).map((report) => report.botId),
    ))
      this.schedule(botId, 0);
  }

  async ready(botId: string): Promise<ReadonlyArray<MissionReport>> {
    const reports = await this.database.undeliveredReports(botId);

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
