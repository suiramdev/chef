import { Option, Schema } from "effect";
import { useSyncExternalStore } from "react";

const storageKey = "chef.keybinds";

export const clickModifiers = ["ctrl", "alt", "shift", "meta"] as const;

export type ClickModifier = (typeof clickModifiers)[number];

export type ClickShortcut = readonly [ClickModifier, ...ClickModifier[]];

export type KeybindAction = "quickArchive";

export type Keybinds = Record<KeybindAction, ClickShortcut>;

export const defaultKeybinds: Keybinds = { quickArchive: ["ctrl"] };

type HeldModifiers = Pick<MouseEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const isMac = navigator.platform.startsWith("Mac");

const modifierLabels: Record<ClickModifier, { mac: string; other: string }> = {
  ctrl: { mac: "⌃ Control", other: "Ctrl" },
  alt: { mac: "⌥ Option", other: "Alt" },
  shift: { mac: "⇧ Shift", other: "Shift" },
  meta: { mac: "⌘ Command", other: "Win" },
};

export function clickModifierLabel(modifier: ClickModifier, mac = isMac): string {
  return modifierLabels[modifier][mac ? "mac" : "other"];
}

export function clickShortcutLabel(shortcut: ReadonlyArray<ClickModifier>, mac = isMac): string {
  return [...shortcut.map((modifier) => clickModifierLabel(modifier, mac)), "Click"].join(" + ");
}

export function heldModifiers(event: HeldModifiers): ReadonlyArray<ClickModifier> {
  const held: Record<ClickModifier, boolean> = {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  };

  return clickModifiers.filter((modifier) => held[modifier]);
}

export function normalizeShortcut(modifiers: Iterable<ClickModifier>): ClickShortcut | undefined {
  const set = new Set(modifiers);
  const [first, ...rest] = clickModifiers.filter((modifier) => set.has(modifier));

  return first ? [first, ...rest] : undefined;
}

export function sameShortcut(a: ReadonlyArray<ClickModifier>, b: ReadonlyArray<ClickModifier>) {
  return a.length === b.length && a.every((modifier, index) => modifier === b[index]);
}

export function matchesClickShortcut(event: HeldModifiers, shortcut: ClickShortcut): boolean {
  return sameShortcut(heldModifiers(event), shortcut);
}

const StoredKeybinds = Schema.fromJsonString(
  Schema.Struct({ quickArchive: Schema.NonEmptyArray(Schema.Literals(clickModifiers)) }),
);

export function parseKeybinds(stored: string | null): Keybinds {
  if (stored === null) return defaultKeybinds;

  return Option.match(Schema.decodeUnknownOption(StoredKeybinds)(stored), {
    onNone: () => defaultKeybinds,
    onSome: ({ quickArchive }) => ({
      quickArchive: normalizeShortcut(quickArchive) ?? defaultKeybinds.quickArchive,
    }),
  });
}

const listeners = new Set<() => void>();
let current: Keybinds | undefined;

export function readKeybinds(): Keybinds {
  current ??= parseKeybinds(localStorage.getItem(storageKey));

  return current;
}

function writeKeybinds(next: Keybinds) {
  current = next;
  localStorage.setItem(storageKey, JSON.stringify(next));

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key !== storageKey) return;
    current = parseKeybinds(event.newValue);
    listener();
  };

  listeners.add(listener);
  window.addEventListener("storage", sync);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", sync);
  };
}

export function useKeybinds() {
  const keybinds = useSyncExternalStore(subscribe, readKeybinds);

  return {
    keybinds,
    bind: (action: KeybindAction, shortcut: ClickShortcut) =>
      writeKeybinds({ ...readKeybinds(), [action]: shortcut }),
    resetAll: () => writeKeybinds(defaultKeybinds),
  };
}
