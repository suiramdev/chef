import { limitStatus, type ProviderUsageWindow } from "@chef/domain";

import { clockTime } from "../../../shared/lib/relative-time";

const tones = {
  allowed: "text-foreground",
  warning: "text-diff-modified-foreground",
  reached: "text-destructive",
};

const statusLabels = {
  allowed: "Within limit",
  warning: "Close to limit",
  reached: "Limit reached",
};

export function UsageMeter({ window, now }: { window: ProviderUsageWindow; now: number }) {
  const status = limitStatus(window);
  const reset = window.resetsAt === null ? null : `Resets ${clockTime(window.resetsAt, now)}`;

  if (window.usedPercent === null)
    return (
      <div role="group" aria-label={`${window.label} quota`} className="w-31 text-xs">
        <p className="text-muted-foreground">{window.label}</p>
        <p className={tones[status]}>{statusLabels[status]}</p>
        {reset && <p className="text-muted-foreground">{reset}</p>}
      </div>
    );

  const used = Math.min(100, Math.max(0, window.usedPercent));

  return (
    <div className="w-31 text-xs">
      <div
        role="meter"
        aria-label={`${window.label} quota`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used}
        aria-valuetext={[`${used}% used`, reset].filter(Boolean).join(", ")}
      >
        <div className="flex justify-between gap-1.5 whitespace-nowrap">
          <span className="text-muted-foreground">{window.label}</span>
          <span className={`tabular-nums ${status === "reached" ? "text-destructive" : ""}`}>
            {used}% used
          </span>
        </div>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 4"
          preserveAspectRatio="none"
          className={`mt-1 h-1 w-full rounded-full bg-border ${tones[status]}`}
        >
          <rect width={used} height="4" fill="currentColor" />
        </svg>
      </div>
      {reset && <p className="mt-1 whitespace-nowrap text-muted-foreground">{reset}</p>}
    </div>
  );
}
