import { Button } from "@chef/ui/components/button";
import { SidebarFooter } from "@chef/ui/components/sidebar";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconClose } from "@pixilui/icons/react/close";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { SettingsCard } from "../../../shared/ui/settings-card";

export function SetupCardView({
  title,
  children,
  onDismiss,
}: {
  title: string;
  children: ReactNode;
  onDismiss(): void;
}) {
  return (
    <SidebarFooter className="group-data-[collapsible=icon]:hidden">
      <SettingsCard>
        <section aria-label={title} className="flex flex-col gap-1 p-2">
          <div className="flex items-center justify-between gap-2 pl-1">
            <h2 className="text-body weight-semibold">{title}</h2>
            <WithTooltip label="Dismiss">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Dismiss"
                onClick={onDismiss}
              >
                <IconClose aria-hidden="true" />
              </Button>
            </WithTooltip>
          </div>
          <ul className="flex flex-col">{children}</ul>
        </section>
      </SettingsCard>
    </SidebarFooter>
  );
}

const row =
  "flex h-7 w-full items-center gap-2 rounded-control px-1 text-left text-body outline-none focus-visible:ring-1 focus-visible:ring-ring [&>svg]:size-4 [&>svg]:shrink-0";

export function SetupTaskView({
  label,
  done,
  onOpen,
}: {
  label: string;
  done: boolean;
  onOpen(): void;
}) {
  if (done)
    return (
      <li className={`${row} text-muted-foreground`}>
        <span
          aria-hidden="true"
          className="grid size-4 place-items-center rounded-full bg-primary text-primary-foreground [&_svg]:size-3"
        >
          <IconCheck />
        </span>
        {label}
        <span className="sr-only">, done</span>
      </li>
    );

  return (
    <li>
      <button type="button" onClick={onOpen} className={`${row} cursor-pointer hover:bg-hover`}>
        <span aria-hidden="true" className="size-4 rounded-full border border-muted-foreground" />
        {label}
      </button>
    </li>
  );
}

export function NextLinkView({
  to,
  icon,
  children,
}: {
  to: string;
  icon: ReactNode;
  children: string;
}) {
  return (
    <li>
      <Link to={to} className={`${row} hover:bg-hover`}>
        {icon}
        {children}
      </Link>
    </li>
  );
}
