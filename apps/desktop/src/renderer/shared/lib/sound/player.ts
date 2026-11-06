import type { AudioPatch, SoundPatch } from "@web-kits/audio";

import { readSoundSettings, updateTones, type SoundPack } from "../../model/sound";
import { readUpdateSoundFile } from "../../model/update-sound-file";
import type { SoundSlot } from "./slots";
import { softenPatch } from "./soften";

const patchModules: Record<SoundPack, () => Promise<{ _patch: SoundPatch }>> = {
  core: () => import("./patches/core"),
  crisp: () => import("./patches/crisp"),
  mechanical: () => import("./patches/mechanical"),
  minimal: () => import("./patches/minimal"),
  organic: () => import("./patches/organic"),
  playful: () => import("./patches/playful"),
  retro: () => import("./patches/retro"),
  soft: () => import("./patches/soft"),
};

const sounds: Record<SoundSlot, string> = {
  tap: "tap",
  "toggle-on": "toggle-on",
  "toggle-off": "toggle-off",
  select: "select",
  open: "expand",
  close: "collapse",
  submit: "send",
  success: "success",
  error: "error",
};

const repeatGap = 150;
const simultaneousUpdatesWindow = 1500;
const anyGap = 40;
const tickGap = 30;
const tickVolume = 0.6;
const tickPitchRange = 600;
const patches = new Map<SoundPack, Promise<AudioPatch>>();
const played = new Map<SoundSlot, number>();
let last = 0;
let lastUpdate = -Infinity;
let lastTick = -Infinity;
let custom: HTMLAudioElement | undefined;
let engine: typeof import("@web-kits/audio") | undefined;

function load(pack: SoundPack): Promise<AudioPatch> {
  let patch = patches.get(pack);

  if (!patch) {
    patch = Promise.all([import("@web-kits/audio"), patchModules[pack]()]).then(
      ([audio, module]) => {
        engine = audio;

        return audio.definePatch(softenPatch(module._patch));
      },
    );

    patches.set(pack, patch);
    patch.catch(() => patches.delete(pack));
  }

  return patch;
}

function audible(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

export function prepareSounds() {
  const { pack, update } = readSoundSettings();
  const needed = [
    ...(pack === "silent" ? [] : [pack]),
    ...(update === "off" || update === "custom" ? [] : [updateTones[update]]),
  ];

  if (needed.length === 0) {
    patches.clear();
    engine?.dispose();

    return;
  }

  for (const next of needed) void load(next).catch(() => undefined);
}

export function playSound(slot: SoundSlot, { preview = false } = {}) {
  const { pack, volume } = readSoundSettings();

  if (pack === "silent" || volume === 0 || !audible()) return;

  const now = performance.now();

  if (!preview && (now - last < anyGap || now - (played.get(slot) ?? -Infinity) < repeatGap))
    return;

  last = now;
  played.set(slot, now);

  load(pack).then(
    (patch) => {
      if (readSoundSettings().pack === pack) patch.play(sounds[slot], { volume });
    },
    () => undefined,
  );
}

export function playTick(position: number) {
  const { pack, volume } = readSoundSettings();

  if (pack === "silent" || volume === 0 || !audible()) return;

  const now = performance.now();

  if (now - lastTick < tickGap) return;
  lastTick = now;

  load(pack).then(
    (patch) => {
      if (readSoundSettings().pack !== pack) return;
      patch.play("tap", {
        volume: volume * tickVolume,
        detune: (position - 0.5) * tickPitchRange,
      });
    },
    () => undefined,
  );
}

async function playFile(volume: number) {
  const sound = await readUpdateSoundFile();

  if (!sound) return;
  custom?.pause();

  const url = URL.createObjectURL(sound.file);
  const audio = new Audio(url);
  const release = () => URL.revokeObjectURL(url);

  audio.volume = volume;
  audio.onended = release;
  audio.onerror = release;
  audio.onpause = release;
  custom = audio;
  await audio.play().catch(release);
}

export function playUpdateSound({ preview = false } = {}) {
  const { update, volume } = readSoundSettings();

  if (update === "off" || volume === 0) return;

  const now = performance.now();

  if (!preview) {
    if (now - lastUpdate < simultaneousUpdatesWindow) return;
    lastUpdate = now;
  }

  if (update === "custom") {
    void playFile(volume).catch(() => undefined);

    return;
  }

  load(updateTones[update]).then(
    (patch) => patch.play("notification", { volume }),
    () => undefined,
  );
}
