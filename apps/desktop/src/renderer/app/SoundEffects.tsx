import { useEffect, useRef } from "react";
import { useSonner } from "sonner";

import {
  playKeystroke,
  playSound,
  playTick,
  prepareSounds,
  resolveKeystroke,
  resolveSoundSlot,
  sliderTickPosition,
  watchEditorKey,
} from "../shared/lib/sound";
import { useSoundSettings } from "../shared/model";

function ToastSounds() {
  const { toasts } = useSonner();
  const heard = useRef<Set<string> | null>(null);

  useEffect(() => {
    const seeding = heard.current === null;
    const seen = (heard.current ??= new Set());

    for (const { id, type } of toasts) {
      if (type !== "success" && type !== "warning" && type !== "error") continue;
      const key = `${id}:${type}`;

      if (seen.has(key)) continue;
      seen.add(key);

      if (!seeding) playSound(type);
    }
  }, [toasts]);

  return null;
}

export function SoundEffects() {
  const { settings } = useSoundSettings();
  const silent = settings.pack === "silent";

  useEffect(prepareSounds, [settings.pack, settings.update]);

  useEffect(() => {
    if (silent) return;

    const pointer = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;

      const slot = resolveSoundSlot(event.target, { type: "pointer" });

      if (slot) playSound(slot);
    };

    const key = (event: KeyboardEvent) => {
      if (event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey)
        return;

      const slot = resolveSoundSlot(event.target, { type: "key", key: event.key });

      if (slot) playSound(slot);
    };

    const ticks = new MutationObserver((records) => {
      for (const { target } of records) {
        const position = sliderTickPosition(target);

        if (position !== null) playTick(position);
      }
    });

    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);
    ticks.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-valuenow"],
    });

    return () => {
      ticks.disconnect();
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [silent]);

  useEffect(() => {
    if (silent || !settings.typing) return;

    let held = false;

    const key = (event: KeyboardEvent) => {
      held = event.repeat;

      if (!event.isComposing) watchEditorKey(event, playKeystroke);
    };

    const input = (event: InputEvent) => {
      const keystroke = resolveKeystroke(event);

      if (keystroke && (!held || keystroke === "delete")) playKeystroke(keystroke);
    };

    document.addEventListener("keydown", key, true);
    document.addEventListener("beforeinput", input, true);

    return () => {
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("beforeinput", input, true);
    };
  }, [silent, settings.typing]);

  return silent ? null : <ToastSounds />;
}
