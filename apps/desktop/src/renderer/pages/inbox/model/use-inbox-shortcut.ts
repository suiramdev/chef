import { useKeyboardShortcut } from "@chef/ui/components/kbd";

const popups = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

export function useInboxShortcut(key: string, act: () => void, enabled: boolean): void {
  useKeyboardShortcut(
    key,
    () => {
      if (!document.activeElement?.closest(popups)) act();
    },
    { enabled },
  );
}
