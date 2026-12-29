import { Button } from "@chef/ui/components/button";
import { IconAddImage } from "@pixilui/icons/react/add-image";
import { IconGif } from "@pixilui/icons/react/gif";
import { IconUndo } from "@pixilui/icons/react/undo";
import type { Ref } from "react";

import { SettingsRow } from "./SettingsLayout";

type Wallpaper = "default" | "photo" | "gif";

const current: Record<Wallpaper, string> = {
  default: "Chef dusk",
  photo: "Your photo",
  gif: "Your GIF",
};

export function WallpaperSettingsView({
  inputRef,
  kind,
  loading,
  onPick,
  onFile,
  onReset,
}: {
  inputRef?: Ref<HTMLInputElement>;
  kind: Wallpaper;
  loading: boolean;
  onPick(kind: "photo" | "gif"): void;
  onFile(file: File | undefined): void;
  onReset(): void;
}) {
  return (
    <SettingsRow
      icon={<IconAddImage />}
      title="Home wallpaper"
      description={
        loading
          ? "Shown behind the Home page."
          : `Current: ${current[kind]}. Photos and GIFs up to 20 MB.`
      }
    >
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" disabled={loading} onClick={() => onPick("photo")}>
          <IconAddImage aria-hidden="true" />
          Choose photo…
        </Button>
        <Button variant="outline" size="sm" disabled={loading} onClick={() => onPick("gif")}>
          <IconGif aria-hidden="true" />
          Choose GIF…
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={loading || kind === "default"}
          onClick={onReset}
        >
          <IconUndo aria-hidden="true" />
          Restore default
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </SettingsRow>
  );
}
