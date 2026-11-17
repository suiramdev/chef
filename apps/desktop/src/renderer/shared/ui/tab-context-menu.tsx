import { IconArrowLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeft";
import { IconArrowLeftRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowLeftRight";
import { IconArrowRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRight";
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import { Fragment, type ReactElement } from "react";

type TabMenuAction = {
  label: string;
  Icon: typeof IconPencil;
  disabled?: boolean;
  separated?: boolean;
  onSelect(): void;
};

export function TabContextMenu<T>({
  tabs,
  tab,
  closable = true,
  onClose,
  onRename,
  children,
}: {
  tabs: ReadonlyArray<T>;
  tab: T;
  closable?: boolean;
  onClose(tabs: ReadonlyArray<T>): void;
  onRename?: () => void;
  children: ReactElement;
}) {
  const index = tabs.indexOf(tab);
  const before = tabs.slice(0, index);
  const after = tabs.slice(index + 1);
  const actions: ReadonlyArray<TabMenuAction> = [
    ...(onRename ? [{ label: "Rename", Icon: IconPencil, onSelect: onRename }] : []),
    {
      label: "Close",
      Icon: IconCrossMedium,
      disabled: !closable,
      separated: onRename !== undefined,
      onSelect: () => onClose([tab]),
    },
    {
      label: "Close other tabs",
      Icon: IconArrowLeftRight,
      disabled: before.length + after.length === 0,
      onSelect: () => onClose([...before, ...after]),
    },
    {
      label: "Close tabs to the left",
      Icon: IconArrowLeft,
      disabled: before.length === 0,
      onSelect: () => onClose(before),
    },
    {
      label: "Close tabs to the right",
      Icon: IconArrowRight,
      disabled: after.length === 0,
      onSelect: () => onClose(after),
    },
  ];

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent>
        {actions.map(({ label, Icon, disabled, separated, onSelect }) => (
          <Fragment key={label}>
            {separated && <ContextMenuSeparator />}
            <ContextMenuItem disabled={disabled} onClick={onSelect}>
              <Icon aria-hidden="true" />
              {label}
            </ContextMenuItem>
          </Fragment>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  );
}
