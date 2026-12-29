import type { ComponentType, MouseEvent, ReactNode } from "react";

export function MissionMenuItemView({
  label,
  icon,
  separated = false,
  destructive = false,
  onSelect,
  onContextMenu,
  Item,
  Separator,
}: {
  label: string;
  icon: ReactNode;
  separated?: boolean;
  destructive?: boolean;
  onSelect(event: MouseEvent): void;
  onContextMenu?(event: MouseEvent): void;
  Item: ComponentType<{
    variant?: "default" | "destructive";
    onClick?: (event: MouseEvent) => void;
    onContextMenu?: (event: MouseEvent) => void;
    children?: ReactNode;
  }>;
  Separator: ComponentType;
}) {
  return (
    <>
      {separated && <Separator />}
      <Item
        variant={destructive ? "destructive" : "default"}
        onClick={onSelect}
        onContextMenu={onContextMenu}
      >
        {icon}
        {label}
      </Item>
    </>
  );
}
