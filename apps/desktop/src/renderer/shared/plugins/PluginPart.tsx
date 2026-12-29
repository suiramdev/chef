import { IconPuzzle } from "@pixilui/icons/react/puzzle";
import type { PluginIcon as Icon } from "@usechef/plugin-sdk/app";
import type { ReactNode } from "react";

import { OverrideBoundary } from "./OverrideBoundary";

export function PluginPart({
  onFailure,
  fallback = null,
  children,
}: {
  onFailure(cause: unknown): void;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  return (
    <OverrideBoundary contained onFailure={onFailure} fallback={fallback}>
      {children}
    </OverrideBoundary>
  );
}

export function PluginPartIcon({
  part: { icon: Icon = IconPuzzle, onFailure },
  className = "size-4 shrink-0",
}: {
  part: { readonly icon?: Icon; onFailure(cause: unknown): void };
  className?: string;
}) {
  return (
    <span aria-hidden="true" className="contents">
      <PluginPart
        onFailure={onFailure}
        fallback={<IconPuzzle aria-hidden="true" className={className} />}
      >
        <Icon className={className} />
      </PluginPart>
    </span>
  );
}
