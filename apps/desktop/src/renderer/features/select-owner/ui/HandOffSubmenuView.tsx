import type { AgentAvatarId } from "@chef/domain";
import { IconHandoff } from "@pixilui/icons/react/handoff";
import type { ComponentType, ReactNode } from "react";

import { AgentAvatarBadge } from "../../../shared/ui/agent-avatar";

export type HandOffMenuParts = {
  Sub: ComponentType<{ children?: ReactNode }>;
  SubTrigger: ComponentType<{ children?: ReactNode }>;
  SubContent: ComponentType<{ className?: string; children?: ReactNode }>;
  RadioGroup: ComponentType<{
    value?: unknown;
    onValueChange?: (value: string) => void;
    children?: ReactNode;
  }>;
  RadioItem: ComponentType<{ value: string; closeOnClick?: boolean; children?: ReactNode }>;
};

export function HandOffSubmenuView({
  label,
  value,
  onValueChange,
  parts: { Sub, SubTrigger, SubContent, RadioGroup },
  children,
}: {
  label: string;
  value: string | null;
  onValueChange(value: string): void;
  parts: Omit<HandOffMenuParts, "RadioItem">;
  children: ReactNode;
}) {
  return (
    <Sub>
      <SubTrigger>
        <IconHandoff aria-hidden="true" />
        {label}
      </SubTrigger>
      <SubContent className="w-60">
        <RadioGroup value={value} onValueChange={onValueChange}>
          {children}
        </RadioGroup>
      </SubContent>
    </Sub>
  );
}

export function HandOffOptionView({
  value,
  name,
  title,
  avatar,
  RadioItem,
}: {
  value: string;
  name: string;
  title: string;
  avatar: AgentAvatarId;
  RadioItem: HandOffMenuParts["RadioItem"];
}) {
  return (
    <RadioItem value={value} closeOnClick>
      <AgentAvatarBadge avatar={avatar} className="size-6" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{name}</span>
        <span className="truncate text-caption text-muted-foreground">{title}</span>
      </span>
    </RadioItem>
  );
}
