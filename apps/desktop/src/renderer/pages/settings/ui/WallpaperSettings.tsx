import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconGif } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGif";
import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1";
import { Button } from "@chef/ui/components/button";
import { useRef, useState } from "react";
import { toast } from "sonner";

import {
  useWallpaper,
  WallpaperError,
  wallpaperTypes,
  type WallpaperKind,
} from "../../../shared/model";
import { SettingsRow } from "./SettingsLayout";

const current: Record<WallpaperKind | "default", string> = {
  default: "Chef dusk",
  photo: "Your photo",
  gif: "Your GIF",
};

export function WallpaperSettings() {
  const { wallpaper, choose, reset } = useWallpaper();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<WallpaperKind>("photo");
  const loading = wallpaper === undefined;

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
    <SettingsRow
      icon={<IconImages1 />}
      title="Home wallpaper"
      description={
        loading
          ? "Shown behind the Home page."
          : `Current: ${current[wallpaper?.kind ?? "default"]}. Photos and GIFs up to 20 MB.`
      }
    >
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" disabled={loading} onClick={() => pick("photo")}>
          <IconImages1 aria-hidden="true" />
          Choose photo…
        </Button>
        <Button variant="outline" size="sm" disabled={loading} onClick={() => pick("gif")}>
          <IconGif aria-hidden="true" />
          Choose GIF…
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={!wallpaper}
          onClick={() =>
            void reset().catch(() => toast.error("Couldn’t restore the default wallpaper."))
          }
        >
          <IconArrowRotateCounterClockwise aria-hidden="true" />
          Restore default
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          void apply(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </SettingsRow>
  );
}
