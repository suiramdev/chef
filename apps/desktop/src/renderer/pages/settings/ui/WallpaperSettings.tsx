import { useRef, useState } from "react";
import { toast } from "sonner";

import {
  useWallpaper,
  WallpaperError,
  wallpaperTypes,
  type WallpaperKind,
} from "../../../shared/model";
import { WallpaperSettingsView } from "./WallpaperSettingsView";

export function WallpaperSettings() {
  const { wallpaper, choose, reset } = useWallpaper();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<WallpaperKind>("photo");

  function pick(next: WallpaperKind) {
    const element = input.current;

    if (!element) return;
    setKind(next);
    element.accept = wallpaperTypes[next].join(",");
    element.click();
  }

  async function apply(file: File | undefined) {
    if (!file) return;

    try {
      await choose(kind, file);
    } catch (cause) {
      toast.error(
        cause instanceof WallpaperError ? cause.message : "Couldn’t save this wallpaper.",
      );
    }
  }

  return (
    <WallpaperSettingsView
      inputRef={input}
      kind={wallpaper?.kind ?? "default"}
      loading={wallpaper === undefined}
      onPick={pick}
      onFile={(file) => void apply(file)}
      onReset={() =>
        void reset().catch(() => toast.error("Couldn’t restore the default wallpaper."))
      }
    />
  );
}
