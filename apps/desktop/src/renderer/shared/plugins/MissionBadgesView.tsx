import { WithTooltip } from "@chef/ui/components/tooltip";
import type { BadgeTone } from "@usechef/plugin-sdk/app";
import type { ReactNode } from "react";

const tones: Record<BadgeTone, string> = {
  neutral: "text-muted-foreground",
  success: "text-diff-added-foreground",
  warning: "text-diff-modified-foreground",
  danger: "text-diff-removed-foreground",
};

export function MissionBadgeView({
  title,
  label,
  icon,
  tone = "neutral",
  icons = false,
}: {
  title: string;
  label: string;
  icon: ReactNode;
  tone?: BadgeTone;
  icons?: boolean;
}) {
  const badge = (
    <span className={`flex min-w-0 items-center gap-1 ${icons ? "shrink-0" : ""} ${tones[tone]}`}>
      {icon}
      <span className={icons ? "sr-only" : "truncate"}>
        {title}: {label}
      </span>
    </span>
  );

  return icons ? <WithTooltip label={`${title}: ${label}`}>{badge}</WithTooltip> : badge;
}

export function MissionBadgesView({
  id,
  icons = false,
  children,
}: {
  id?: string;
  icons?: boolean;
  children?: ReactNode;
}) {
  return (
    <span
      id={id}
      className={
        icons
          ? "relative flex max-w-14 shrink-0 items-center gap-1.5 overflow-hidden empty:hidden"
          : "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption empty:hidden"
      }
    >
      {children}
    </span>
  );
}
