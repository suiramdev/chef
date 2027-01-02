import { Option, Schema } from "effect";
import { useSyncExternalStore } from "react";

export const soundPacks = [
  "glass",
  "wood",
  "synth",
  "paper",
  "felt",
  "brass",
  "drop",
  "retro",
] as const;

export type SoundPack = (typeof soundPacks)[number];

export const soundPackLabels: Record<SoundPack | "silent", string> = {
  silent: "Silent",
  glass: "Glass",
  wood: "Wood",
  synth: "Synth",
  paper: "Paper",
  felt: "Felt",
  brass: "Brass",
  drop: "Drop",
  retro: "Retro",
};

const retiredPackNames = [
  "minimal",
  "soft",
  "crisp",
  "core",
  "mechanical",
  "organic",
  "playful",
] as const;

const retiredPacks: Record<(typeof retiredPackNames)[number], SoundPack> = {
  minimal: "glass",
  soft: "felt",
  crisp: "synth",
  core: "glass",
  mechanical: "paper",
  organic: "brass",
  playful: "drop",
};

const isRetiredPack = Schema.is(Schema.Literals(retiredPackNames));

const updateToneNames = ["chime", "bell", "blip", "pop", "arcade"] as const;

export type UpdateTone = (typeof updateToneNames)[number];

export const updateTones: Record<UpdateTone, SoundPack> = {
  chime: "glass",
  bell: "brass",
  blip: "synth",
  pop: "drop",
  arcade: "retro",
};

export const builtInUpdateSounds = ["off", ...updateToneNames] as const;

export const updateSoundLabels: Record<UpdateSound, string> = {
  off: "None",
  chime: "Chime",
  bell: "Bell",
  blip: "Blip",
  pop: "Pop",
  arcade: "Arcade",
  custom: "Your file",
};

const updateSounds = [...builtInUpdateSounds, "custom"] as const;

export type UpdateSound = (typeof updateSounds)[number];

const UpdateSoundChoice = Schema.Literals(updateSounds);

const SoundSettings = Schema.Struct({
  pack: Schema.Literals(["silent", ...soundPacks]),
  volume: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  update: UpdateSoundChoice,
  typing: Schema.Boolean,
});

export type SoundSettings = typeof SoundSettings.Type;

export const defaultSoundSettings: SoundSettings = {
  pack: "silent",
  volume: 0.5,
  update: "chime",
  typing: false,
};

const StoredSettings = Schema.Struct({
  pack: Schema.Literals(["silent", ...soundPacks, ...retiredPackNames]),
  volume: SoundSettings.fields.volume,
  update: Schema.optional(UpdateSoundChoice),
  typing: Schema.optional(SoundSettings.fields.typing),
});

const storageKey = "chef.sounds";

const StoredSoundSettings = Schema.fromJsonString(StoredSettings);

export function parseSoundSettings(stored: string | null): SoundSettings {
  if (stored === null) return defaultSoundSettings;

  return Option.match(Schema.decodeUnknownOption(StoredSoundSettings)(stored), {
    onNone: () => defaultSoundSettings,
    onSome: ({ pack, volume, update, typing }) => ({
      pack: isRetiredPack(pack) ? retiredPacks[pack] : pack,
      volume,
      update: update ?? defaultSoundSettings.update,
      typing: typing ?? defaultSoundSettings.typing,
    }),
  });
}

const listeners = new Set<() => void>();
let current: SoundSettings | undefined;

export function readSoundSettings(): SoundSettings {
  current ??= parseSoundSettings(localStorage.getItem(storageKey));

  return current;
}

function writeSoundSettings(next: SoundSettings) {
  current = next;
  localStorage.setItem(storageKey, JSON.stringify(next));

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key !== storageKey) return;
    current = parseSoundSettings(event.newValue);
    listener();
  };

  listeners.add(listener);
  window.addEventListener("storage", sync);

  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", sync);
  };
}

export function useSoundSettings() {
  const settings = useSyncExternalStore(subscribe, readSoundSettings);

  return {
    settings,
    choosePack: (pack: SoundSettings["pack"]) =>
      writeSoundSettings({ ...readSoundSettings(), pack }),
    chooseUpdate: (update: UpdateSound) => writeSoundSettings({ ...readSoundSettings(), update }),
    changeTyping: (typing: boolean) => writeSoundSettings({ ...readSoundSettings(), typing }),
    changeVolume: (volume: number) =>
      writeSoundSettings({ ...readSoundSettings(), volume: Math.min(1, Math.max(0, volume)) }),
  };
}
