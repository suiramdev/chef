import { isMissionUnread, type Bot, type Mission } from "@chef/domain";
import {
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@chef/ui/components/context-menu";
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@chef/ui/components/dropdown-menu";
import { IconArchive } from "@pixilui/icons/react/archive";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconMailCheck } from "@pixilui/icons/react/mail-check";
import { IconUnread } from "@pixilui/icons/react/unread";
import { type ComponentProps, type MouseEvent, type ReactNode, useState } from "react";
import { toast } from "sonner";

import { ArchiveMissionDialog, useArchiveMission } from "../../../features/archive-mission";
import { DeleteMissionDialog } from "../../../features/delete-mission";
import {
  HandOffSubmenu,
  MissionsHandOffSubmenu,
  type HandOffMenuParts,
} from "../../../features/select-owner";
import { desktop, useDesktopState } from "../../../shared/api";
import {
  clickShortcutLabel,
  matchesClickShortcut,
  useKeybinds,
  type ClickShortcut,
} from "../../../shared/model";
import { PluginMissionMenuItems, useHasPluginMenuItems } from "../../../shared/plugins";
import { MissionMenuItemView } from "./MissionMenuView";
import { RenameMissionDialog } from "./RenameMissionDialog";

const contextMenuParts: HandOffMenuParts = {
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
  RadioGroup: ContextMenuRadioGroup,
  RadioItem: ContextMenuRadioItem,
};

const dropdownMenuParts: HandOffMenuParts = {
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
  RadioGroup: DropdownMenuRadioGroup,
  RadioItem: DropdownMenuRadioItem,
};

type MissionMenuAction = {
  label: string;
  Icon: typeof IconArchive;
  separated?: boolean;
  destructive?: boolean;
  onSelect(event: MouseEvent): void;
  onContextMenu?(event: MouseEvent): void;
};

type MissionMenuParts = Pick<ComponentProps<typeof MissionMenuItemView>, "Item" | "Separator">;

function modifierClick(shortcut: ClickShortcut, normal: () => void, quick: () => void) {
  return {
    onClick: (event: MouseEvent) => (matchesClickShortcut(event, shortcut) ? quick() : normal()),
    onContextMenu: (event: MouseEvent) => {
      const macControlClick =
        shortcut.includes("ctrl") && event.button === 0 && matchesClickShortcut(event, shortcut);

      if (!macControlClick) return;
      event.preventDefault();
      quick();
    },
  };
}

function MenuItems({
  actions,
  Item,
  Separator,
}: {
  actions: ReadonlyArray<MissionMenuAction>;
} & MissionMenuParts) {
  return actions.map(({ label, Icon, separated, destructive, onSelect, onContextMenu }) => (
    <MissionMenuItemView
      key={label}
      label={label}
      icon={<Icon aria-hidden="true" />}
      separated={separated}
      destructive={destructive}
      onSelect={onSelect}
      onContextMenu={onContextMenu}
      Item={Item}
      Separator={Separator}
    />
  ));
}

export type MissionMenu = {
  unread: boolean;
  editing: ReadonlyArray<MissionMenuAction>;
  removing: ReadonlyArray<MissionMenuAction>;
  archiveClick: ReturnType<typeof modifierClick>;
  quickArchiveLabel: string;
  leave: (() => void) | undefined;
  dialogs: ReactNode;
};

export function useMissionMenu(mission: Mission, onLeave?: () => void): MissionMenu {
  const { view } = useDesktopState();
  const { keybinds } = useKeybinds();
  const { archive } = useArchiveMission(mission);
  const [dialog, setDialog] = useState<"rename" | "archive" | "delete" | null>(null);
  const show = (next: "rename" | "archive" | "delete") => {
    onLeave?.();
    setDialog(next);
  };

  const unread = isMissionUnread(mission, view.status === "ready" ? view.snapshot.threads : []);
  const archiveClick = modifierClick(
    keybinds.quickArchive,
    () => show("archive"),
    () => void archive(),
  );

  const editing: ReadonlyArray<MissionMenuAction> = [
    { label: "Rename", Icon: IconEdit, onSelect: () => show("rename") },
    {
      label: unread ? "Mark as read" : "Mark as unread",
      Icon: unread ? IconMailCheck : IconUnread,
      onSelect: () =>
        void desktop
          .navigate({ type: "set-mission-read", missionId: mission.id, read: unread })
          .catch(() =>
            toast.error(
              unread
                ? "Couldn't mark the mission as read."
                : "Couldn't mark the mission as unread.",
            ),
          ),
    },
  ];

  const removing: ReadonlyArray<MissionMenuAction> = [
    {
      label: "Archive",
      Icon: IconArchive,
      separated: true,
      onSelect: archiveClick.onClick,
      onContextMenu: archiveClick.onContextMenu,
    },
    { label: "Delete", Icon: IconDelete, destructive: true, onSelect: () => show("delete") },
  ];

  return {
    unread,
    editing,
    removing,
    archiveClick,
    quickArchiveLabel: clickShortcutLabel(keybinds.quickArchive),
    leave: onLeave,
    dialogs: (
      <>
        <RenameMissionDialog
          mission={mission}
          open={dialog === "rename"}
          onOpenChange={(open) => setDialog(open ? "rename" : null)}
        />
        <ArchiveMissionDialog
          mission={mission}
          open={dialog === "archive"}
          onOpenChange={(open) => setDialog(open ? "archive" : null)}
        />
        <DeleteMissionDialog
          mission={mission}
          open={dialog === "delete"}
          onOpenChange={(open) => setDialog(open ? "delete" : null)}
        />
      </>
    ),
  };
}

function MissionMenuItems({
  mission,
  menu,
  parts,
  Item,
  Separator,
}: {
  mission: Mission;
  menu: MissionMenu;
  parts: HandOffMenuParts;
} & MissionMenuParts) {
  const extended = useHasPluginMenuItems("mission-menu");

  return (
    <>
      <MenuItems actions={menu.editing} Item={Item} Separator={Separator} />
      <HandOffSubmenu mission={mission} parts={parts} />
      {extended && <Separator />}
      <PluginMissionMenuItems mission={mission} Item={Item} onPress={menu.leave} />
      <MenuItems actions={menu.removing} Item={Item} Separator={Separator} />
    </>
  );
}

export function MissionContextMenuItems(props: { mission: Mission; menu: MissionMenu }) {
  return (
    <MissionMenuItems
      {...props}
      parts={contextMenuParts}
      Item={ContextMenuItem}
      Separator={ContextMenuSeparator}
    />
  );
}

export function MissionDropdownMenuItems(props: { mission: Mission; menu: MissionMenu }) {
  return (
    <MissionMenuItems
      {...props}
      parts={dropdownMenuParts}
      Item={DropdownMenuItem}
      Separator={DropdownMenuSeparator}
    />
  );
}

export function MissionsHandOffContextMenu(props: {
  missions: ReadonlyArray<Mission>;
  bots: ReadonlyArray<Bot>;
  label: string;
}) {
  return <MissionsHandOffSubmenu {...props} parts={contextMenuParts} />;
}
