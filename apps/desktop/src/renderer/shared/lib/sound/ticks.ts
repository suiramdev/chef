const sliders = "input[type=range],[role=slider]";

function bound(element: Element, aria: string, native: string, fallback: number): number {
  const value = Number(element.getAttribute(aria) ?? element.getAttribute(native) ?? fallback);

  return Number.isFinite(value) ? value : fallback;
}

function engaged(element: Element): boolean {
  const root = element.closest("[data-slot=slider]") ?? element;

  return root.contains(document.activeElement) || root.matches(":active");
}

export function sliderTickPosition(target: Node): number | null {
  if (!(target instanceof Element) || !target.matches(sliders)) return null;
  if (target.closest("[data-sound=off]") || target.matches(":disabled")) return null;
  if (target.getAttribute("aria-disabled") === "true" || !engaged(target)) return null;

  const now = Number(target.getAttribute("aria-valuenow") ?? Number.NaN);
  const min = bound(target, "aria-valuemin", "min", 0);
  const max = bound(target, "aria-valuemax", "max", 100);

  if (!Number.isFinite(now) || max <= min) return null;

  return Math.min(1, Math.max(0, (now - min) / (max - min)));
}
