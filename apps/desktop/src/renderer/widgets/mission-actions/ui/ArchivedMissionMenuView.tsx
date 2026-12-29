import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconMore } from "@pixilui/icons/react/more";
import { IconUndo } from "@pixilui/icons/react/undo";
import type { ComponentProps, ComponentType, MouseEvent, ReactNode } from "react";

export function ArchivedMissionMenuItemsView({
  restoreLabel,
  disabled,
  deletable = true,
  pluginItems,
  onRestore,
  onDelete,
  Item,
  Separator,
}: {
  restoreLabel: "Restore" | "Unarchive";
  disabled: boolean;
  deletable?: boolean;
  pluginItems?: ReactNode;
  onRestore(): void;
  onDelete(): void;
  Item: ComponentType<{
    variant?: "default" | "destructive";
    disabled?: boolean;
    onClick?: (event: MouseEvent) => void;
    children?: ReactNode;
  }>;
  Separator: ComponentType;
}) {
  return (
    <>
      <Item disabled={disabled} onClick={onRestore}>
        <IconUndo aria-hidden="true" />
        {restoreLabel}
      </Item>
      {pluginItems && <Separator />}
      {pluginItems}
      <Separator />
      <Item variant="destructive" disabled={disabled || !deletable} onClick={onDelete}>
        <IconDelete aria-hidden="true" />
        Delete permanently
      </Item>
    </>
  );
}

export function ArchivedMissionMoreActionsView({
  name,
  size,
  onOpenChange,
  children,
}: {
  name: string;
  size: ComponentProps<typeof Button>["size"];
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size={size}
            aria-label={`More actions for ${name}`}
          />
        }
      >
        <IconMore aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
