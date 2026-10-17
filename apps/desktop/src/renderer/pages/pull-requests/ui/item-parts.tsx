import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconCircleX } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleX";
import { IconPullRequest } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPullRequest";
import { IconRecord } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconRecord";
import type { ForgeItem } from "@chef/domain";
import type { CSSProperties } from "react";

export function ItemStateIcon({ item, className = "" }: { item: ForgeItem; className?: string }) {
  const Icon = item.kind === "issue" ? IconRecord : IconPullRequest;

  return (
    <Icon
      aria-hidden="true"
      className={`shrink-0 ${item.draft ? "text-muted-foreground" : "text-diff-added-foreground"} ${className}`}
    />
  );
}

export function stateLabel(item: ForgeItem): string {
  if (item.kind === "issue") return "Open issue";

  return item.draft ? "Draft pull request" : "Open pull request";
}

const checks: Record<
  NonNullable<ForgeItem["checks"]>,
  { label: string; icon: typeof IconCircleCheck; color: string }
> = {
  pending: {
    label: "Checks running",
    icon: IconCircleDotted,
    color: "text-diff-modified-foreground",
  },
  success: { label: "Checks passed", icon: IconCircleCheck, color: "text-diff-added-foreground" },
  failure: { label: "Checks failed", icon: IconCircleX, color: "text-destructive" },
};

export function ChecksIcon({ state }: { state: NonNullable<ForgeItem["checks"]> }) {
  const { label, icon: Icon, color } = checks[state];

  return (
    <span title={label} className="inline-flex">
      <Icon aria-hidden="true" className={`size-3.5 ${color}`} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function checksLabel(state: NonNullable<ForgeItem["checks"]>): string {
  return checks[state].label;
}

export const reviewLabels: Record<NonNullable<ForgeItem["review"]>, string> = {
  approved: "Approved",
  "changes-requested": "Changes requested",
  "review-required": "Review required",
};

export function LabelDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="size-2 shrink-0 rounded-full bg-(--label)"
      style={
        {
          "--label": /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : "var(--muted-foreground)",
        } as CSSProperties // SAFETY: CSSProperties omits custom properties.
      }
    />
  );
}
