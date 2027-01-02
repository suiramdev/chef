import { useRef } from "react";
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
import { SoundSettingsView, UpdateSoundRowView } from "./SoundSettingsView";

const packs = [
  { value: "silent", label: soundPackLabels.silent },
  ...soundPacks.map((pack) => ({ value: pack, label: soundPackLabels[pack] })),
] as const;

function UpdateSoundRow() {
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
    <UpdateSoundRowView
      inputRef={input}
      accept={updateSoundTypes.join(",")}
      loading={loading}
      sounds={updates.map((item) => item.value)}
      soundName={(value) => updates.find((item) => item.value === value)?.label ?? value}
      sound={settings.update}
      onImport={() => input.current?.click()}
      onSoundChange={(next) => {
        const update = updates.find((item) => item.value === next);

        if (!update) return;
        chooseUpdate(update.value);
        playUpdateSound({ preview: true });
      }}
      onFile={(file) => void importFile(file)}
    />
  );
}

export function SoundSettings() {
  const { settings, choosePack, changeTyping, changeVolume } = useSoundSettings();

  return (
    <SoundSettingsView
      packs={packs.map((item) => item.value)}
      packName={(value) => packs.find((item) => item.value === value)?.label ?? value}
      pack={settings.pack}
      silent={settings.pack === "silent" && settings.update === "off"}
      volume={Math.round(settings.volume * 100)}
      typing={settings.typing}
      typingDisabled={settings.pack === "silent"}
      onTypingChange={changeTyping}
      updateSound={<UpdateSoundRow />}
      onPackChange={(next) => {
        const pack = packs.find((item) => item.value === next);

        if (!pack) return;
        choosePack(pack.value);
        playSound("tap", { preview: true });
      }}
      onVolumeChange={(volume) => changeVolume(volume / 100)}
      onVolumeCommitted={() => {
        if (settings.pack === "silent") playUpdateSound({ preview: true });
      }}
    />
  );
}
