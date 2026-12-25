import { clockTime } from "@chef/client-runtime/model-accounts";
import type { ProviderUsageWindow } from "@chef/domain";

export function UsageMeter({ window, now }: { window: ProviderUsageWindow; now: number }) {
  const used = Math.min(100, Math.max(0, window.usedPercent));
  const tone =
    used >= 100
      ? "text-destructive"
      : used >= 80
        ? "text-diff-modified-foreground"
        : "text-foreground";

  return (
    <div
      role="meter"
      aria-label={`${window.label} quota`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={used}
      aria-valuetext={`${used}% used${window.resetsAt === null ? "" : `, resets ${clockTime(window.resetsAt, now)}`}`}
      title={window.resetsAt === null ? undefined : `Resets ${clockTime(window.resetsAt, now)}`}
      className="w-31 text-xs"
    >
      <div className="flex justify-between gap-1.5 whitespace-nowrap">
        <span className="text-muted-foreground">{window.label}</span>
        <span className={`tabular-nums ${used >= 100 ? "text-destructive" : ""}`}>
          {used}% used
        </span>
      </div>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 4"
        preserveAspectRatio="none"
        className={`mt-1 h-1 w-full rounded-full bg-border ${tone}`}
      >
        <rect width={used} height="4" fill="currentColor" />
      </svg>
    </div>
  );
}
