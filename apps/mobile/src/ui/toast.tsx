import { useEffect, useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

import type { IconName } from "./icon";
import { ToastView } from "./toast-view";

type Toast = {
  readonly id: number;
  readonly text: string;
  readonly icon: IconName;
  readonly action?: { readonly label: string; readonly onPress: () => void };
};

const shownFor = 4500;
const listeners = new Set<() => void>();
let current: Toast | null = null;
let count = 0;

function publish(next: Toast | null) {
  current = next;

  for (const listener of listeners) listener();
}

export function toast(
  text: string,
  options: { readonly icon?: IconName; readonly action?: Toast["action"] } = {},
): void {
  count += 1;
  publish({ id: count, text, icon: options.icon ?? "check", action: options.action });
  AccessibilityInfo.announceForAccessibility(text);
}

export const toastError = (text: string): void => toast(text, { icon: "warning" });

export function Toaster() {
  const shown = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => publish(null), shownFor);

    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown) return null;

  return (
    <ToastView
      toastKey={shown.id}
      text={shown.text}
      icon={shown.icon}
      actionLabel={shown.action?.label}
      onAction={() => {
        shown.action?.onPress();
        publish(null);
      }}
    />
  );
}
