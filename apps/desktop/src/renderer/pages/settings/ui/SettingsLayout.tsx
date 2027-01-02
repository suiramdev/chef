import { Skeleton } from "@chef/ui/components/skeleton";
import { IconForward } from "@pixilui/icons/react/forward";
import { useId, type ComponentType, type ReactNode } from "react";

import { SettingsChoiceOption, SettingsChoiceView } from "./SettingsChoiceView";

export { SettingsCard, SettingsRow } from "../../../shared/ui/settings-card";

export function SettingsPage({
  eyebrow,
  title,
  description,
  icon,
  actions,
  back,
  children,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  back?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col">
      {back && <div className="px-4 pt-3">{back}</div>}
      <section className="mx-auto w-full max-w-3xl px-6 pt-10 pb-16 sm:pt-12">
        <header className="flex flex-wrap items-start gap-3">
          {icon}
          <div className="min-w-0 flex-1">
            {eyebrow && (
              <p className="mb-1 text-caption weight-semibold text-muted-foreground">{eyebrow}</p>
            )}
            <h1 className="text-display weight-bold break-words">{title}</h1>
            {description && <p className="mt-1 text-body text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
        <div className="mt-8 flex flex-col gap-10">{children}</div>
      </section>
    </div>
  );
}

export function SettingsRowSkeleton() {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-3">
      <Skeleton className="size-8 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </div>
    </div>
  );
}

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="text-subtitle weight-semibold">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-body text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SettingsChoice<Value extends string>({
  label,
  value,
  options,
  onChoose,
}: {
  label: string;
  value: Value | undefined;
  options: ReadonlyArray<{
    value: Value;
    label: string;
    icon?: ComponentType<{ "aria-hidden"?: boolean | "true" }>;
  }>;
  onChoose(next: Value): void;
}) {
  return (
    <SettingsChoiceView
      label={label}
      value={value}
      onChoose={(chosen) => {
        const next = options.find((option) => option.value === chosen);

        if (next) onChoose(next.value);
      }}
    >
      {options.map(({ value: option, label: text, icon: Icon }) => (
        <SettingsChoiceOption
          key={option}
          value={option}
          icon={Icon && <Icon aria-hidden="true" />}
        >
          {text}
        </SettingsChoiceOption>
      ))}
    </SettingsChoiceView>
  );
}

export const settingsLinkRow =
  "block transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

export function SettingsRowChevron() {
  return <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;
}
