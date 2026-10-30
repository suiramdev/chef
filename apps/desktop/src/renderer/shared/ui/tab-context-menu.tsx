import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@chef/ui/components/context-menu";
import type { ReactElement } from "react";

export function TabContextMenu<T>({
  tabs,
  tab,
  closable = true,
  onClose,
  children,
}: {
  tabs: ReadonlyArray<T>;
  tab: T;
  closable?: boolean;
  onClose(tabs: ReadonlyArray<T>): void;
  children: ReactElement;
}) {
  const index = tabs.indexOf(tab);
  const before = tabs.slice(0, index);
  const after = tabs.slice(index + 1);

  return (
    <ContextMenu>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent>
        <ContextMenuItem disabled={!closable} onClick={() => onClose([tab])}>
          Close
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={before.length + after.length === 0}
          onClick={() => onClose([...before, ...after])}
        >
          Close other tabs
        </ContextMenuItem>
        <ContextMenuItem disabled={before.length === 0} onClick={() => onClose(before)}>
          Close tabs to the left
        </ContextMenuItem>
        <ContextMenuItem disabled={after.length === 0} onClick={() => onClose(after)}>
          Close tabs to the right
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
