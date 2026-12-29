import type { Mission } from "@chef/domain";
import { ContextMenuItem, ContextMenuSeparator } from "@chef/ui/components/context-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@chef/ui/components/dropdown-menu";
import type { ComponentProps } from "react";

import { PluginMissionMenuItems, useHasPluginMenuItems } from "../../../shared/plugins";
import {
  ArchivedMissionMenuItemsView,
  ArchivedMissionMoreActionsView,
} from "./ArchivedMissionMenuView";

type ArchivedMissionMenu = {
  mission: Mission;
  restoreLabel: "Restore" | "Unarchive";
  disabled: boolean;
  deletable?: boolean;
  onRestore(): void;
  onDelete(): void;
};

function ArchivedMissionMenuItems({
  mission,
  Item,
  Separator,
  ...menu
}: ArchivedMissionMenu &
  Pick<ComponentProps<typeof ArchivedMissionMenuItemsView>, "Item" | "Separator">) {
  const extended = useHasPluginMenuItems("mission-menu");

  return (
    <ArchivedMissionMenuItemsView
      {...menu}
      pluginItems={extended && <PluginMissionMenuItems mission={mission} Item={Item} />}
      Item={Item}
      Separator={Separator}
    />
  );
}

export function ArchivedMissionContextMenuItems(props: ArchivedMissionMenu) {
  return (
    <ArchivedMissionMenuItems {...props} Item={ContextMenuItem} Separator={ContextMenuSeparator} />
  );
}

export function ArchivedMissionMoreActions({
  size,
  onOpenChange,
  ...menu
}: ArchivedMissionMenu &
  Pick<ComponentProps<typeof ArchivedMissionMoreActionsView>, "size" | "onOpenChange">) {
  if (!useHasPluginMenuItems("mission-menu")) return null;

  return (
    <ArchivedMissionMoreActionsView
      name={menu.mission.name}
      size={size}
      onOpenChange={onOpenChange}
    >
      <ArchivedMissionMenuItems
        {...menu}
        Item={DropdownMenuItem}
        Separator={DropdownMenuSeparator}
      />
    </ArchivedMissionMoreActionsView>
  );
}
