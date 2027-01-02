import type { LocalTool } from "@chef/domain";
import { IconDone } from "@pixilui/icons/react/done";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconWarning } from "@pixilui/icons/react/warning";

const labels: Record<LocalTool["status"], string> = {
  installed: "Installed",
  missing: "Not installed",
  error: "Unavailable",
};

const icons: Record<LocalTool["status"], typeof IconDone> = {
  installed: IconDone,
  missing: IconProgress,
  error: IconWarning,
};

export function ToolStatusIcon({
  status,
  className,
}: {
  status: LocalTool["status"];
  className?: string;
}) {
  const Icon = icons[status];

  return (
    <Icon
      aria-hidden="true"
      className={`${status === "installed" ? "text-primary" : "text-muted-foreground"}${className ? ` ${className}` : ""}`}
    />
  );
}

export function ToolStatusBadge({ status }: { status: LocalTool["status"] }) {
  return (
    <span className="shrink-0 rounded-control bg-muted px-2 py-0.5 text-caption">
      {labels[status]}
    </span>
  );
}

export function releaseNumber(text: string | null): string | undefined {
  return text?.match(/\bv?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/)?.[1];
}
