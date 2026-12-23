import type { CommandScope } from "@chef/protocol";
import { IconGitBranch } from "@pixilui/icons/react/git-branch";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconMonitor } from "@pixilui/icons/react/monitor";
import { IconSmartphone } from "@pixilui/icons/react/smartphone";
import { IconTablet } from "@pixilui/icons/react/tablet";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import type { ReactNode } from "react";

import { type Device, deviceKind, isSensitive } from "../model/devices";

const sensitiveIcons: Partial<Record<CommandScope, typeof IconTerminal>> = {
  git: IconGitBranch,
  terminal: IconTerminal,
  admin: IconGuardrail,
};

export function ScopeChips({ scopes }: { scopes: ReadonlyArray<CommandScope> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {scopes.map((scope) => {
        const Icon = sensitiveIcons[scope];

        return (
          <span
            key={scope}
            className={`inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-xs font-medium ${
              isSensitive(scope)
                ? "bg-diff-modified-foreground/10 text-diff-modified-foreground"
                : "bg-muted text-foreground"
            }`}
          >
            {Icon && <Icon aria-hidden="true" className="size-3" />}
            {scope}
          </span>
        );
      })}
    </span>
  );
}

export function StatusDot({ tone }: { tone: "online" | "offline" | "warning" }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block size-1.5 shrink-0 rounded-full ${
        tone === "online"
          ? "bg-diff-added-foreground"
          : tone === "warning"
            ? "bg-diff-modified-foreground"
            : "bg-muted-foreground/60"
      }`}
    />
  );
}

export function Tag({
  tone,
  icon,
  children,
}: {
  tone: "success" | "warning" | "muted";
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium [&_svg]:size-3 ${
        tone === "success"
          ? "bg-diff-added-foreground/10 text-diff-added-foreground"
          : tone === "warning"
            ? "bg-diff-modified-foreground/10 text-diff-modified-foreground"
            : "border text-muted-foreground"
      }`}
    >
      {icon}
      {children}
    </span>
  );
}

export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs text-foreground">{children}</span>;
}

export function DeviceIcon({ device }: { device: Device }) {
  const kind = deviceKind(device);
  const Icon =
    kind === "tablet"
      ? IconTablet
      : kind === "phone-island"
        ? IconSmartphone
        : kind === "phone"
          ? IconSmartphone
          : IconMonitor;

  return <Icon />;
}
