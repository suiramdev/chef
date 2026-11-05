import { IconBell } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBell";
import { IconImport } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImport";
import { IconSoundFx } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSoundFx";
import { IconVolumeHalf } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconVolumeHalf";
import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Slider } from "@chef/ui/components/slider";
import { useId, useRef } from "react";
import { toast } from "sonner";

import { playSound, playUpdateSound } from "../../../shared/lib/sound";
import {
  builtInUpdateSounds,
  soundPackLabels,
  soundPacks,
  updateSoundLabels,
  UpdateSoundError,
  updateSoundTypes,
  useSoundSettings,
  useUpdateSoundFile,
} from "../../../shared/model";
import { SettingsRow } from "./SettingsLayout";

const packs = [
  { value: "silent", label: soundPackLabels.silent },
  ...soundPacks.map((pack) => ({ value: pack, label: soundPackLabels[pack] })),
] as const;

function fraction(value: number | readonly number[]): number {
  return ([value].flat()[0] ?? 0) / 100;
}

function UpdateSoundRow() {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { settings, chooseUpdate } = useSoundSettings();
  const { sound, loading, choose } = useUpdateSoundFile();
  const updates = [
    ...builtInUpdateSounds.map((value) => ({ value, label: updateSoundLabels[value] })),
    ...(sound || settings.update === "custom"
      ? [{ value: "custom" as const, label: sound?.name ?? updateSoundLabels.custom }]
      : []),
  ];

  async function importFile(file: File | undefined) {
    if (!file) return;

    try {
      await choose(file);
    } catch (cause) {
      toast.error(cause instanceof UpdateSoundError ? cause.message : "Couldn’t save this sound.");

      return;
    }

    chooseUpdate("custom");
    playUpdateSound({ preview: true });
  }

  return (
    <SettingsRow
      icon={<IconBell />}
      title={<label htmlFor={`${id}-update`}>Update sound</label>}
      description="Plays when a mission gets a reply you haven’t read, even while Chef is in the background."
    >
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => input.current?.click()}
        >
          <IconImport aria-hidden="true" />
          Import…
        </Button>
        <Select
          items={updates}
          value={settings.update}
          onValueChange={(next) => {
            const update = updates.find((item) => item.value === next);

            if (!update) return;
            chooseUpdate(update.value);
            playUpdateSound({ preview: true });
          }}
        >
          <SelectTrigger id={`${id}-update`} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {updates.map((item) => (
              <SelectItem key={item.value} value={item.value} data-sound="off">
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <input
        ref={input}
        type="file"
        accept={updateSoundTypes.join(",")}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          void importFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </SettingsRow>
  );
}

export function SoundSettings() {
  const id = useId();
  const { settings, choosePack, changeVolume } = useSoundSettings();
  const silent = settings.pack === "silent" && settings.update === "off";

  return (
    <>
      <SettingsRow
        icon={<IconSoundFx />}
        title={<label htmlFor={`${id}-pack`}>Sound pack</label>}
        description="Plays a short sound when you use buttons, menus, and toggles."
      >
        <Select
          items={packs}
          value={settings.pack}
          onValueChange={(next) => {
            const pack = packs.find((item) => item.value === next);

            if (!pack) return;
            choosePack(pack.value);
            playSound("tap", { preview: true });
          }}
        >
          <SelectTrigger id={`${id}-pack`} className="w-48 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {packs.map((item) => (
              <SelectItem key={item.value} value={item.value} data-sound="off">
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      <UpdateSoundRow />
      <SettingsRow
        icon={<IconVolumeHalf />}
        title={<span id={`${id}-volume`}>Volume</span>}
        description={
          silent ? "Choose a sound pack or an update sound to adjust the volume." : undefined
        }
      >
        <div className="w-48 shrink-0">
          <Slider
            aria-labelledby={`${id}-volume`}
            min={0}
            max={100}
            step={5}
            disabled={silent}
            value={[Math.round(settings.volume * 100)]}
            onValueChange={(value) => changeVolume(fraction(value))}
            onValueCommitted={() =>
              settings.pack === "silent"
                ? playUpdateSound({ preview: true })
                : playSound("tap", { preview: true })
            }
          />
        </div>
      </SettingsRow>
    </>
  );
}
