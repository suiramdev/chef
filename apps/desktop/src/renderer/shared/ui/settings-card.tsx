import { Elevated } from "@chef/ui/fluid/elevated";
import type { ComponentProps, ReactNode } from "react";

export function SettingsCard({
  className = "",
  ...props
}: Omit<ComponentProps<typeof Elevated>, "offset" | "className"> & { className?: string }) {
  return (
    <Elevated
      offset={2}
      shadowLevel={2}
      className={`divide-y overflow-hidden rounded-control ${className}`}
      {...props}
    />
  );
}

export function SettingsRow({
  icon,
  title,
  description,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-3">
      {icon && (
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-control border bg-muted/40 text-muted-foreground [&_svg]:size-4"
        >
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-body weight-semibold break-words">{title}</div>
        {description && (
          <div className="mt-0.5 text-caption text-muted-foreground">{description}</div>
        )}
      </div>
      {children}
    </div>
  );
}
