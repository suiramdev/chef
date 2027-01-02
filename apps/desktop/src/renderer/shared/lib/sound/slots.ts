export const soundSlots = [
  "tap",
  "toggle-on",
  "toggle-off",
  "select",
  "open",
  "close",
  "submit",
  "copy",
  "success",
  "warning",
  "error",
] as const;

export type SoundSlot = (typeof soundSlots)[number];

export type SoundTrigger = { type: "pointer" } | { type: "key"; key: string };

const interactive = [
  "button",
  "a[href]",
  "summary",
  "input[type=checkbox]",
  "input[type=radio]",
  "[role=button]",
  "[role=link]",
  "[role=tab]",
  "[role=combobox]",
  "[role=menuitem]",
  "[role=menuitemcheckbox]",
  "[role=menuitemradio]",
  "[role=option]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=radio]",
  "[data-sound]",
].join(",");

const toggles = [
  "[role=switch]",
  "[role=checkbox]",
  "[role=menuitemcheckbox]",
  "input[type=checkbox]",
  "[aria-pressed]",
].join(",");

const radios = ["[role=radio]", "[role=menuitemradio]", "input[type=radio]"].join(",");

const closers = [
  "[data-slot=dialog-close]",
  "[data-slot=sheet-close]",
  "[data-slot=drawer-close]",
  "[data-slot=alert-dialog-cancel]",
].join(",");

const openers = [
  "[aria-haspopup]:not([aria-haspopup=false])",
  "[data-slot=dialog-trigger]",
  "[data-slot=alert-dialog-trigger]",
  "[data-slot=sheet-trigger]",
  "[data-slot=drawer-trigger]",
].join(",");

const layers = "[role=dialog],[role=alertdialog],[role=menu],[role=listbox]";

const textInputs = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "color",
  "file",
]);

function isSlot(value: string | null): value is SoundSlot {
  return soundSlots.some((slot) => slot === value);
}

function isElement(target: EventTarget | null): target is Element {
  return target !== null && "closest" in target;
}

function editable(element: Element): boolean {
  const tag = element.tagName.toLowerCase();

  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input")
    return !textInputs.has((element.getAttribute("type") ?? "text").toLowerCase());

  return !!element.closest("[contenteditable]:not([contenteditable=false])");
}

function disabled(element: Element): boolean {
  return (
    element.hasAttribute("disabled") ||
    element.hasAttribute("data-disabled") ||
    element.getAttribute("aria-disabled") === "true" ||
    !!element.closest("fieldset[disabled]")
  );
}

function checked(element: Element): boolean {
  return (
    element.getAttribute("aria-checked") === "true" ||
    element.getAttribute("aria-pressed") === "true" ||
    element.hasAttribute("data-checked") ||
    element.hasAttribute("data-pressed") ||
    element.matches(":checked")
  );
}

function keyed(target: Element, key: string): SoundSlot | null | undefined {
  if (key === "Escape")
    return target.closest(layers) || target.getAttribute("aria-expanded") === "true"
      ? "close"
      : null;

  if (key !== "Enter" && key !== " ") return null;
  if (!editable(target)) return undefined;

  return key === "Enter" &&
    target.getAttribute("aria-expanded") === "true" &&
    target.hasAttribute("aria-activedescendant")
    ? "select"
    : null;
}

export function resolveSoundSlot(
  target: EventTarget | null,
  trigger: SoundTrigger,
): SoundSlot | null {
  if (!isElement(target)) return null;
  if (target.closest("[data-sound=off]")) return null;

  if (trigger.type === "key") {
    const slot = keyed(target, trigger.key);

    if (slot !== undefined) return slot;
  } else if (editable(target)) return null;

  const element = target.closest(interactive);

  if (!element || disabled(element)) return null;
  if (trigger.type === "key" && trigger.key === " " && element.matches("a[href]:not([role])"))
    return null;

  const override = element.closest("[data-sound]")?.getAttribute("data-sound") ?? null;

  if (isSlot(override)) return override;
  if (element.matches("[data-slot=composer-submit]:not([data-mode=stop])")) return null;
  if (element.matches("[data-streamdown$=copy-button]")) return null;
  if (element.matches(radios)) return "toggle-on";
  if (element.matches(toggles)) return checked(element) ? "toggle-off" : "toggle-on";
  if (element.matches(closers)) return "close";

  const expanded = element.getAttribute("aria-expanded");

  if (expanded !== null) return expanded === "true" ? "close" : "open";
  if (element.matches(openers)) return "open";
  if (element.matches("[role=option],[role=menuitem]")) return "select";

  return "tap";
}
