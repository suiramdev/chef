import type { AiFinding, AiReview } from "@chef/domain";

import { bySeverity } from "../lib/ai-review";
import { useReviewDrafts } from "./review-drafts";
import { useItemMissions, type ItemMission } from "./use-item-missions";

export type FindingStanding =
  | { type: "open" }
  | { type: "mission"; entry: ItemMission }
  | { type: "drafted" }
  | { type: "published" }
  | { type: "dismissed" }
  | { type: "resolved" };

export type ReviewFinding = { finding: AiFinding; standing: FindingStanding };

const order: ReadonlyArray<FindingStanding["type"]> = [
  "open",
  "mission",
  "drafted",
  "published",
  "dismissed",
  "resolved",
];

export const isClosed = ({ type }: FindingStanding): boolean =>
  type === "dismissed" || type === "resolved";

export function useReviewFindings(itemId: string, reviews: ReadonlyArray<AiReview>) {
  const drafts = useReviewDrafts(itemId);
  const missionsOf = useItemMissions();
  const review = reviews.find(({ status }) => status === "completed");

  function standingOf(finding: AiFinding): FindingStanding {
    if (finding.state === "dismissed" || finding.state === "resolved")
      return { type: finding.state };

    if (finding.publishedAt !== null) return { type: "published" };
    if (drafts.some((draft) => draft.findingId === finding.id)) return { type: "drafted" };
    const [entry] = finding.missionId === null ? [] : missionsOf([finding.missionId]);

    return entry && entry.mission.archivedAt === null
      ? { type: "mission", entry }
      : { type: "open" };
  }

  const findings = bySeverity(review?.findings ?? [])
    .map((finding): ReviewFinding => ({ finding, standing: standingOf(finding) }))
    .toSorted(
      (left, right) => order.indexOf(left.standing.type) - order.indexOf(right.standing.type),
    );

  return {
    review,
    findings,
    open: findings.filter(({ standing }) => standing.type === "open").length,
  };
}
