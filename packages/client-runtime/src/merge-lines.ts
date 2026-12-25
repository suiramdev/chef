import type { ForgeItemDetail, PullRequestCheck } from "@chef/domain";

import { listNames } from "./names";
import { plural } from "./plural";

type PullRequestDetail = NonNullable<ForgeItemDetail["pullRequest"]>;

export type MergeLine = { state: PullRequestCheck["state"]; title: string; note?: string };

export function overallCheck(checks: ReadonlyArray<PullRequestCheck>): PullRequestCheck["state"] {
  if (checks.some((check) => check.state === "failure")) return "failure";
  if (checks.some((check) => check.state === "pending")) return "pending";

  return checks.some((check) => check.state === "success") ? "success" : "skipped";
}

export function approvalLine({
  reviewers,
  approvals,
  review,
}: PullRequestDetail): MergeLine | undefined {
  const named = (state: (typeof reviewers)[number]["state"]) =>
    reviewers.filter((reviewer) => reviewer.state === state).map((reviewer) => reviewer.name);

  const refused = named("changes-requested");
  const approved = named("approved");
  const waiting = named("waiting");
  const given = approvals?.given ?? approved.length;
  const required = approvals?.required ?? null;

  if (refused.length > 0)
    return { state: "failure", title: `Changes requested by ${listNames(refused)}` };

  if (review === "changes-requested") return { state: "failure", title: "Changes requested" };

  if (required !== null && given < required)
    return {
      state: "pending",
      title: `${given} of ${plural(required, "approval")}`,
      note: approved.length > 0 ? `${listNames(approved)} approved` : undefined,
    };

  if (given > 0 && review !== "review-required")
    return {
      state: "success",
      title: approved.length > 0 ? `Approved by ${listNames(approved)}` : plural(given, "approval"),
      note: required ? `${given} of ${required} required` : undefined,
    };

  return waiting.length > 0 || review === "review-required"
    ? {
        state: "pending",
        title: "Waiting for a review",
        note: waiting.length > 0 ? `${listNames(waiting)} asked to review` : undefined,
      }
    : undefined;
}

export function checksLine(
  checks: ReadonlyArray<PullRequestCheck>,
  pipeline: boolean,
): MergeLine | undefined {
  if (checks.length === 0) return undefined;
  const state = overallCheck(checks);
  const named = checks.filter((check) => check.state === state).map((check) => check.name);
  const subject = pipeline ? "Pipeline" : plural(named.length, "check");
  const shown = named.length > 3 ? [...named.slice(0, 3), `${named.length - 3} more`] : named;

  if (state === "failure") return { state, title: `${subject} failed`, note: listNames(shown) };

  if (state === "pending") return { state, title: `${subject} running`, note: listNames(shown) };

  return { state, title: `${subject} ${state === "success" ? "passed" : "skipped"}` };
}
