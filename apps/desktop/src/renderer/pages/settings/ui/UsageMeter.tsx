import { clockTime } from "@chef/client-runtime/model-accounts";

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

export function UsageMeter({
  label,
  usedPercent,
  status,
  resetsAt,
  now,
}: {
  label: string;
  usedPercent: number | null;
  status: keyof typeof tones;
  resetsAt: number | null;
  now: number;
}) {
  const reset = resetsAt === null ? null : clockTime(resetsAt, now);

  if (usedPercent === null)
    return (
      <div role="group" aria-label={`${label} quota`} className="w-31 text-caption">
        <p className="text-muted-foreground">{label}</p>
        <p className={tones[status]}>{statusLabels[status]}</p>
        {reset && <p className="text-muted-foreground">Resets {reset}</p>}
      </div>
    );

  const used = Math.min(100, Math.max(0, usedPercent));

  return (
    <div className="w-31 text-caption">
      <div
        role="meter"
        aria-label={`${label} quota`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={used}
        aria-valuetext={`${used}% used${reset === null ? "" : `, resets ${reset}`}`}
      >
        <div className="flex justify-between gap-1.5 whitespace-nowrap">
          <span className="text-muted-foreground">{label}</span>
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
      {reset && <p className="mt-1 whitespace-nowrap text-muted-foreground">Resets {reset}</p>}
    </div>
  );
}
