import { IconArchive } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArchive";
import { IconEmail2Check } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEmail2Check";
import { IconEmail2Unread } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconEmail2Unread";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan";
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
import { type ComponentType, Fragment, type MouseEvent, type ReactNode, useState } from "react";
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
  Item: ComponentType<{
    variant?: "default" | "destructive";
    onClick?: (event: MouseEvent) => void;
    onContextMenu?: (event: MouseEvent) => void;
    children?: ReactNode;
  }>;
  Separator: ComponentType;
}) {
  return actions.map(({ label, Icon, separated, destructive, onSelect, onContextMenu }) => (
    <Fragment key={label}>
      {separated && <Separator />}
      <Item
        variant={destructive ? "destructive" : "default"}
        onClick={onSelect}
        onContextMenu={onContextMenu}
      >
        <Icon aria-hidden="true" />
        {label}
      </Item>
    </Fragment>
  ));
}

export type MissionMenu = {
  unread: boolean;
  editing: ReadonlyArray<MissionMenuAction>;
  removing: ReadonlyArray<MissionMenuAction>;
  archiveClick: ReturnType<typeof modifierClick>;
  quickArchiveLabel: string;
  dialogs: ReactNode;
};

export function useMissionMenu(mission: Mission, onDialogOpen?: () => void): MissionMenu {
  const { view } = useDesktopState();
  const { keybinds } = useKeybinds();
  const { archive } = useArchiveMission(mission);
  const [dialog, setDialog] = useState<"rename" | "archive" | "delete" | null>(null);
  const show = (next: "rename" | "archive" | "delete") => {
    onDialogOpen?.();
    setDialog(next);
  };

  const unread = isMissionUnread(mission, view.status === "ready" ? view.snapshot.threads : []);
  const archiveClick = modifierClick(
    keybinds.quickArchive,
    () => show("archive"),
    () => void archive(),
  );

  const editing: ReadonlyArray<MissionMenuAction> = [
    { label: "Rename", Icon: IconPencil, onSelect: () => show("rename") },
    {
      label: unread ? "Mark as read" : "Mark as unread",
      Icon: unread ? IconEmail2Check : IconEmail2Unread,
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
    { label: "Delete", Icon: IconTrashCan, destructive: true, onSelect: () => show("delete") },
  ];

  return {
    unread,
    editing,
    removing,
    archiveClick,
    quickArchiveLabel: clickShortcutLabel(keybinds.quickArchive),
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

export function MissionContextMenuItems({
  mission,
  menu,
}: {
  mission: Mission;
  menu: MissionMenu;
}) {
  return (
    <>
      <MenuItems actions={menu.editing} Item={ContextMenuItem} Separator={ContextMenuSeparator} />
      <HandOffSubmenu mission={mission} parts={contextMenuParts} />
      <MenuItems actions={menu.removing} Item={ContextMenuItem} Separator={ContextMenuSeparator} />
    </>
  );
}

export function MissionsHandOffContextMenu(props: {
  missions: ReadonlyArray<Mission>;
  bots: ReadonlyArray<Bot>;
  label: string;
}) {
  return <MissionsHandOffSubmenu {...props} parts={contextMenuParts} />;
}

export function MissionDropdownMenuItems({
  mission,
  menu,
}: {
  mission: Mission;
  menu: MissionMenu;
}) {
  return (
    <>
      <MenuItems actions={menu.editing} Item={DropdownMenuItem} Separator={DropdownMenuSeparator} />
      <HandOffSubmenu mission={mission} parts={dropdownMenuParts} />
      <MenuItems
        actions={menu.removing}
        Item={DropdownMenuItem}
        Separator={DropdownMenuSeparator}
      />
    </>
  );
}
