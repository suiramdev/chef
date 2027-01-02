import { Button } from "@chef/ui/components/button";
import { Kbd, KbdGroup } from "@chef/ui/components/kbd";
import { useEffect, useId, useRef, useState } from "react";

import {
  clickShortcutLabel,
  heldModifiers,
  normalizeShortcut,
  type ClickModifier,
  type ClickShortcut,
} from "../../../shared/model";

const modifierKeys = new Set(["Control", "Alt", "Shift", "Meta", "OS"]);

function ShortcutKeys({ modifiers }: { modifiers: ReadonlyArray<ClickModifier> }) {
  return (
    <KbdGroup>
      {clickShortcutLabel(modifiers)
        .split(" + ")
        .map((part) => (
          <Kbd key={part}>{part}</Kbd>
        ))}
    </KbdGroup>
  );
}

export function ShortcutRecorder({
  label,
  shortcut,
  onRecord,
}: {
  label: string;
  shortcut: ClickShortcut;
  onRecord: (shortcut: ClickShortcut) => void;
}) {
  const hintId = useId();
  const [recording, setRecording] = useState(false);
  const [held, setHeld] = useState<ReadonlyArray<ClickModifier>>([]);
  const [rejected, setRejected] = useState(false);
  const record = useRef(onRecord);

  record.current = onRecord;

  useEffect(() => {
    if (!recording) return;
    const pressed = new Set<ClickModifier>();

    const stop = () => {
      setRecording(false);
      setHeld([]);
      setRejected(false);
    };

    const keydown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (event.key === "Escape" && pressed.size === 0) {
        stop();

        return;
      }

      if (!modifierKeys.has(event.key)) {
        setRejected(true);

        return;
      }

      for (const modifier of heldModifiers(event)) pressed.add(modifier);
      setHeld(normalizeShortcut(pressed) ?? []);
      setRejected(false);
    };

    const keyup = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (heldModifiers(event).length > 0) return;
      const next = normalizeShortcut(pressed);

      if (!next) return;
      record.current(next);
      stop();
    };

    window.addEventListener("keydown", keydown, true);
    window.addEventListener("keyup", keyup, true);
    window.addEventListener("blur", stop);

    return () => {
      window.removeEventListener("keydown", keydown, true);
      window.removeEventListener("keyup", keyup, true);
      window.removeEventListener("blur", stop);
    };
  }, [recording]);

  const hint = rejected
    ? "Use Ctrl, Alt, Shift, or the system key only. The click completes the shortcut."
    : "Hold the modifier keys you want, then release them. Esc cancels.";

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant={recording ? "secondary" : "outline"}
        size="sm"
        aria-label={
          recording
            ? `Recording shortcut for ${label}`
            : `${label} shortcut: ${clickShortcutLabel(shortcut)}. Change`
        }
        aria-describedby={recording ? hintId : undefined}
        onClick={() => setRecording((value) => !value)}
        onBlur={() => setRecording(false)}
      >
        {recording && held.length === 0 ? (
          "Press modifier keys…"
        ) : (
          <ShortcutKeys modifiers={recording ? held : shortcut} />
        )}
      </Button>
      <p id={hintId} aria-live="polite" className="text-caption text-muted-foreground">
        {recording ? hint : ""}
      </p>
    </div>
  );
}
