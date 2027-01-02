import type { InboxItem } from "@chef/client-runtime/inbox";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { useInbox } from "../pages/inbox";
import { useCapsLightSettings } from "../shared/model";

function watchFocus(listener: () => void) {
  window.addEventListener("focus", listener);
  window.addEventListener("blur", listener);

  return () => {
    window.removeEventListener("focus", listener);
    window.removeEventListener("blur", listener);
  };
}

const pathOf = ({ place }: InboxItem) =>
  place.type === "mission" ? `/missions/${place.missionId}` : `/agents/${place.botId}`;

export function CapsLight() {
  const { enabled } = useCapsLightSettings();
  const pathname = useLocation({ select: (location) => location.pathname });
  const focused = useSyncExternalStore(watchFocus, () => document.hasFocus());
  const items = useInbox();
  const signalled = useRef<ReadonlySet<string> | null>(null);

  useEffect(() => {
    if (enabled) void window.chef.capsLightSupported();
  }, [enabled]);

  useEffect(() => {
    const waiting = enabled
      ? items.filter(
          (item) =>
            item.kind === "waiting" &&
            !(focused && (pathname === "/inbox" || pathname.startsWith(pathOf(item)))),
        )
      : [];

    const before = signalled.current;

    signalled.current = new Set(waiting.map(({ id }) => id));

    if (waiting.some(({ id }) => !before?.has(id))) window.chef.setCapsLight("blink");
    else if (waiting.length === 0 && before?.size !== 0) window.chef.setCapsLight("off");
  }, [enabled, focused, items, pathname]);

  return null;
}
