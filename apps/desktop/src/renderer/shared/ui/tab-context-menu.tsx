import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowLeftRight } from "@pixilui/icons/react/arrow-left-right";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconClose } from "@pixilui/icons/react/close";
import { IconEdit } from "@pixilui/icons/react/edit";
import { Fragment, type ReactElement } from "react";

type TabMenuAction = {
  label: string;
  Icon: typeof IconEdit;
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
    ...(onRename ? [{ label: "Rename", Icon: IconEdit, onSelect: onRename }] : []),
    {
      label: "Close",
      Icon: IconClose,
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
