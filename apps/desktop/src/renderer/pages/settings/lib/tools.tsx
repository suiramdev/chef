import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import type { LocalTool } from "@chef/domain";

const labels: Record<LocalTool["status"], string> = {
  installed: "Installed",
  missing: "Not installed",
  error: "Unavailable",
};

const icons: Record<LocalTool["status"], typeof IconCircleCheck> = {
  installed: IconCircleCheck,
  missing: IconCircleDotted,
  error: IconExclamationTriangle,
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
  return <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs">{labels[status]}</span>;
}

export function releaseNumber(text: string | null): string | undefined {
  return text?.match(/\bv?(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/)?.[1];
}
