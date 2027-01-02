import type { BuiltinCue, PlayOptions, Theme } from "@anaarsonist/ruido";

import {
  readSoundSettings,
  updateTones,
  type SoundPack,
  type SoundSettings,
} from "../../model/sound";
import { readUpdateSoundFile } from "../../model/update-sound-file";
import type { SoundSlot } from "./slots";
import type { Keystroke } from "./typing";

type Ruido = typeof import("@anaarsonist/ruido");

type LoadedPack = { ruido: Ruido; theme: Theme };

const themeModules: Record<SoundPack, () => Promise<Theme>> = {
  glass: () => import("@anaarsonist/ruido/themes/glass").then(({ glass }) => glass),
  wood: () => import("@anaarsonist/ruido/themes/wood").then(({ wood }) => wood),
  synth: () => import("@anaarsonist/ruido/themes/synth").then(({ synth }) => synth),
  paper: () => import("./themes/paper").then(({ paper }) => paper),
  felt: () => import("./themes/felt").then(({ felt }) => felt),
  brass: () => import("./themes/brass").then(({ brass }) => brass),
  drop: () => import("./themes/drop").then(({ drop }) => drop),
  retro: () => import("./themes/retro").then(({ retro }) => retro),
};

const cues: Record<SoundSlot, { cue: BuiltinCue } & PlayOptions> = {
  tap: { cue: "tap", emphasis: "subtle" },
  "toggle-on": { cue: "toggle", emphasis: "subtle" },
  "toggle-off": { cue: "toggle", emphasis: "subtle", pitch: -3 },
  select: { cue: "select", emphasis: "subtle" },
  open: { cue: "open", emphasis: "subtle" },
  close: { cue: "close", emphasis: "subtle" },
  submit: { cue: "tap" },
  copy: { cue: "success", emphasis: "subtle" },
  success: { cue: "success" },
  warning: { cue: "warning" },
  error: { cue: "error" },
};

const keystrokes: Record<Keystroke, PlayOptions> = {
  character: { emphasis: "subtle" },
  space: { emphasis: "subtle", pitch: -1.5 },
  delete: { emphasis: "subtle", pitch: -3 },
  enter: { pitch: -1 },
};

const attentionCue: PlayOptions = { emphasis: "strong", pitch: -5 };
const repeatGap = 150;
const copyToastGap = 400;
const simultaneousUpdatesWindow = 1500;
const anyGap = 40;
const tickGap = 30;
const outputLevel = 0.5;
const tickVolume = 0.6;
const tickPitchRange = 6;
const packs = new Map<SoundPack, Promise<LoadedPack>>();
const played = new Map<SoundSlot, number>();
let last = 0;
let lastUpdate = -Infinity;
let lastAttention = -Infinity;
let lastTick = -Infinity;
let custom: HTMLAudioElement | undefined;
let engine: Ruido | undefined;

function load(pack: SoundPack): Promise<LoadedPack> {
  let loaded = packs.get(pack);

  if (!loaded) {
    loaded = Promise.all([import("@anaarsonist/ruido"), themeModules[pack]()]).then(
      ([ruido, theme]) => {
        engine = ruido;

        return { ruido, theme };
      },
    );

    packs.set(pack, loaded);
    loaded.catch(() => packs.delete(pack));
  }

  return loaded;
}

function audible(): boolean {
  return document.visibilityState === "visible" && document.hasFocus();
}

function attentionPack({ pack, update }: SoundSettings): SoundPack | null {
  if (update === "off") return null;
  if (update !== "custom") return updateTones[update];

  return pack === "silent" ? null : pack;
}

export function prepareSounds() {
  const { pack, update } = readSoundSettings();
  const needed = [
    ...(pack === "silent" ? [] : [pack]),
    ...(update === "off" || update === "custom" ? [] : [updateTones[update]]),
  ];

  if (needed.length === 0) {
    engine?.stopAll();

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

  if (slot === "success" && now - (played.get("copy") ?? -Infinity) < copyToastGap) return;

  last = now;
  played.set(slot, now);

  load(pack).then(
    ({ ruido, theme }) => {
      if (readSoundSettings().pack !== pack) return;
      const { cue, ...options } = cues[slot];

      ruido.play(cue, { ...options, theme, volume: volume * outputLevel });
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
    ({ ruido, theme }) => {
      if (readSoundSettings().pack !== pack) return;
      ruido.play("tap", {
        theme,
        emphasis: "subtle",
        volume: volume * outputLevel * tickVolume,
        pitch: (position - 0.5) * tickPitchRange,
      });
    },
    () => undefined,
  );
}

export function playKeystroke(keystroke: Keystroke) {
  const { pack, volume, typing } = readSoundSettings();

  if (!typing || pack === "silent" || volume === 0 || !audible()) return;

  load(pack).then(
    ({ ruido, theme }) => {
      if (readSoundSettings().pack === pack)
        ruido.play("type", { ...keystrokes[keystroke], theme, volume: volume * outputLevel });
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

  audio.volume = volume * outputLevel;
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
    ({ ruido, theme }) => ruido.play("notify", { theme, volume: volume * outputLevel }),
    () => undefined,
  );
}

export function playAttentionSound() {
  const settings = readSoundSettings();
  const { update, volume } = settings;

  if (update === "off" || volume === 0) return;

  const now = performance.now();

  if (now - lastAttention < simultaneousUpdatesWindow) return;
  lastAttention = now;
  lastUpdate = now;

  const pack = attentionPack(settings);

  if (pack === null) {
    void playFile(volume).catch(() => undefined);

    return;
  }

  load(pack).then(
    ({ ruido, theme }) =>
      ruido.play("notify", { ...attentionCue, theme, volume: volume * outputLevel }),
    () => undefined,
  );
}
