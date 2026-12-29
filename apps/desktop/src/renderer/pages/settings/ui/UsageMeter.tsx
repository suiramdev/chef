import { clockTime } from "@chef/client-runtime/model-accounts";

export function UsageMeter({
  label,
  usedPercent,
  resetsAt,
  now,
}: {
  label: string;
  usedPercent: number;
  resetsAt: number | null;
  now: number;
}) {
  const used = Math.min(100, Math.max(0, usedPercent));
  const tone =
    used >= 100
      ? "text-destructive"
      : used >= 80
        ? "text-diff-modified-foreground"
        : "text-foreground";

  return (
    <div
      role="meter"
      aria-label={`${label} quota`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={used}
      aria-valuetext={`${used}% used${resetsAt === null ? "" : `, resets ${clockTime(resetsAt, now)}`}`}
      title={resetsAt === null ? undefined : `Resets ${clockTime(resetsAt, now)}`}
      className="w-31 text-xs"
    >
      <div className="flex justify-between gap-1.5 whitespace-nowrap">
        <span className="text-muted-foreground">{label}</span>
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
