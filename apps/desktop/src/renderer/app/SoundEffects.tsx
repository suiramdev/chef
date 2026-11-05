import { useEffect, useRef } from "react";
import { useSonner } from "sonner";

import { playSound, prepareSounds, resolveSoundSlot } from "../shared/lib/sound";
import { useSoundSettings } from "../shared/model";

function ToastSounds() {
  const { toasts } = useSonner();
  const heard = useRef<Set<string> | null>(null);

  useEffect(() => {
    const seeding = heard.current === null;
    const seen = (heard.current ??= new Set());

    for (const { id, type } of toasts) {
      if (type !== "success" && type !== "error") continue;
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

    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", key, true);

    return () => {
      document.removeEventListener("pointerdown", pointer, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [silent]);

  return silent ? null : <ToastSounds />;
}
