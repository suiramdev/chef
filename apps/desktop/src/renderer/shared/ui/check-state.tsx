import type { PullRequestCheck } from "@chef/domain";
import { IconDone } from "@pixilui/icons/react/done";
import { IconFailed } from "@pixilui/icons/react/failed";
import { IconMinusCircle } from "@pixilui/icons/react/minus-circle";
import { IconProgress } from "@pixilui/icons/react/progress";

export const checkStateLabels: Record<PullRequestCheck["state"], string> = {
  pending: "Pending",
  success: "Passed",
  failure: "Failed",
  skipped: "Skipped",
};

const checkIcons: Record<PullRequestCheck["state"], typeof IconDone> = {
  pending: IconProgress,
  success: IconDone,
  failure: IconFailed,
  skipped: IconMinusCircle,
};

const checkColors: Record<PullRequestCheck["state"], string> = {
  pending: "text-diff-modified-foreground",
  success: "text-diff-added-foreground",
  failure: "text-destructive",
  skipped: "text-muted-foreground",
};

export function overallCheck(checks: ReadonlyArray<PullRequestCheck>): PullRequestCheck["state"] {
  if (checks.some((check) => check.state === "failure")) return "failure";
  if (checks.some((check) => check.state === "pending")) return "pending";

  return checks.some((check) => check.state === "success") ? "success" : "skipped";
}

export function CheckStateIcon({
  state,
  className = "size-4",
  still,
}: {
  state: PullRequestCheck["state"];
  className?: string;
  still?: boolean;
}) {
  const Icon = checkIcons[state];

  return (
    <Icon
      still={still}
      aria-hidden="true"
      className={`shrink-0 ${className} ${checkColors[state]}`}
    />
  );
}
