import { IconArrowRotateCounterClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateCounterClockwise";
import { IconGif } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGif";
import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { useRef, useState } from "react";
import { toast } from "sonner";

import {
  WallpaperError,
  wallpaperTypes,
  type Wallpaper,
  type WallpaperKind,
} from "../model/wallpaper";

const current: Record<WallpaperKind | "default", string> = {
  default: "Chef dusk",
  photo: "Your photo",
  gif: "Your GIF",
};

export function WallpaperMenu({
  wallpaper,
  onChoose,
  onReset,
}: {
  wallpaper: Wallpaper | undefined;
  onChoose(kind: WallpaperKind, file: File): Promise<void>;
  onReset(): Promise<void>;
}) {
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
      await onChoose(kind, file);
    } catch (cause) {
      toast.error(
        cause instanceof WallpaperError ? cause.message : "Couldn’t save this wallpaper.",
      );
    }
  }

  return (
    <>
      <DropdownMenu>
        <Button
          variant="secondary"
          size="sm"
          disabled={wallpaper === undefined}
          render={<DropdownMenuTrigger />}
        >
          <IconImages1 aria-hidden="true" />
          Wallpaper
        </Button>
        <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="w-52">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{current[wallpaper?.kind ?? "default"]}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => pick("photo")}>
              <IconImages1 aria-hidden="true" />
              Choose photo…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => pick("gif")}>
              <IconGif aria-hidden="true" />
              Choose GIF…
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!wallpaper}
            onClick={() =>
              void onReset().catch(() => toast.error("Couldn’t restore the default wallpaper."))
            }
          >
            <IconArrowRotateCounterClockwise aria-hidden="true" />
            Restore default
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
    </>
  );
}
