import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import type { MissionUsageSummary } from "@chef/client-runtime/mission-usage";
import { formatFullDate } from "@chef/client-runtime/relative-time";
import type { Mission, WorkspaceComparison, WorkspacePullRequest } from "@chef/domain";

import { costLabel } from "./usage-format";

export type ReceiptRow = { label: string; value: string };

export type MissionReceipt = {
  name: string | null;
  servedBy: string | null;
  date: string;
  sections: ReadonlyArray<ReadonlyArray<ReceiptRow>>;
  total: ReceiptRow;
};

const states = { open: "Open", draft: "Draft", merged: "Merged", closed: "Closed" } as const;

const counts = new Intl.NumberFormat("en-US");

function workingTime(durationMs: number) {
  if (durationMs < 1000) return `${durationMs} ms`;
  const seconds = Math.round(durationMs / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours > 0) return `${hours} h ${minutes} min`;

  return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

const cost = (costUsd: number | null) => (costUsd === null ? "Unavailable" : costLabel(costUsd));

export function missionReceipt({
  mission,
  ownerName,
  usage,
  partial,
  modelNames,
  pullRequests,
  lineChanges,
  hideNames,
}: {
  mission: Pick<Mission, "name" | "lastActivityAt">;
  ownerName: string | undefined;
  usage: MissionUsageSummary;
  partial: boolean;
  modelNames: ReadonlyMap<string, string>;
  pullRequests: ReadonlyArray<WorkspacePullRequest>;
  lineChanges: WorkspaceComparison | null;
  hideNames: boolean;
}): MissionReceipt {
  const found = pullRequests.flatMap(({ provider, result }) =>
    result.status === "found" ? [{ provider, ...result.pullRequest }] : [],
  );

  const work: Array<ReceiptRow> = [];

  if (usage.tokens?.inputTokens != null)
    work.push({ label: "Tokens in", value: counts.format(usage.tokens.inputTokens) });

  if (usage.tokens?.outputTokens != null)
    work.push({ label: "Tokens out", value: counts.format(usage.tokens.outputTokens) });

  if (usage.durationMs !== null)
    work.push({ label: "Working time", value: workingTime(usage.durationMs) });

  if (usage.runCount > 0) work.push({ label: "Runs", value: counts.format(usage.runCount) });

  const changes: Array<ReceiptRow> = [];

  if (lineChanges && lineChanges.changedFiles > 0)
    changes.push(
      { label: "Files changed", value: counts.format(lineChanges.changedFiles) },
      { label: "Lines added", value: `+${counts.format(lineChanges.additions)}` },
      { label: "Lines removed", value: `−${counts.format(lineChanges.deletions)}` },
    );

  for (const { provider, number, state } of found) {
    const { Request } = forgeCopy(provider);

    changes.push({
      label: hideNames ? Request : `${Request} ${changeRequestReference(provider, number)}`,
      value: states[state],
    });
  }

  return {
    name: hideNames ? null : mission.name,
    servedBy: hideNames ? null : (ownerName ?? null),
    date: formatFullDate(mission.lastActivityAt),
    sections: [
      usage.modelCosts
        .toSorted((left, right) => (right.costUsd ?? -1) - (left.costUsd ?? -1))
        .map(({ model, costUsd }) => ({
          label: modelNames.get(model) ?? model,
          value: cost(costUsd),
        })),
      work,
      changes,
    ].filter((rows) => rows.length > 0),
    total: { label: partial ? "Total (partial)" : "Total", value: cost(usage.costUsd) },
  };
}
