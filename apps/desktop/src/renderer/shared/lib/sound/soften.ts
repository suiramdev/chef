import type {
  Filter,
  Layer,
  MultiLayerSound,
  OscillatorSource,
  SoundDefinition,
  SoundPatch,
  Source,
} from "@web-kits/audio";
import { Schema } from "effect";

type Pitch = OscillatorSource["frequency"];

const ceiling = 1200;
const minimumAttack = 0.004;
const minimumDecay = 0.035;
const minimumRelease = 0.03;
const fmScale = 0.4;
const gainScale = 0.75;
const maximumGain = 0.15;
const maximumResonance = 1.5;
const maximumBandCenter = 2000;
const gentleLowpass: Filter = { type: "lowpass", frequency: 3500, resonance: 0.5 };

const steepLowpass: Filter[] = [
  { type: "lowpass", frequency: 1800, resonance: 0.5 },
  { type: "lowpass", frequency: 1800, resonance: 0.5 },
];

const harsh = new Set<Source["type"]>(["noise", "square", "sawtooth"]);
const isSteadyPitch = Schema.is(Schema.Number);

function isLayered(sound: SoundDefinition): sound is MultiLayerSound {
  return Object.hasOwn(sound, "layers");
}

export function soundLayers(sound: SoundDefinition): Layer[] {
  return isLayered(sound) ? sound.layers : [sound];
}

export function highestPitch(pitch: Pitch): number {
  return isSteadyPitch(pitch) ? pitch : Math.max(pitch.start, pitch.end);
}

function lowpasses(source: Source): Filter[] {
  return harsh.has(source.type) ? steepLowpass : [gentleLowpass];
}

function transpose(pitch: Pitch, factor: number): Pitch {
  return isSteadyPitch(pitch)
    ? pitch * factor
    : { start: pitch.start * factor, end: pitch.end * factor };
}

function octaveDown(source: Source): Source {
  if (
    source.type !== "sine" &&
    source.type !== "triangle" &&
    source.type !== "square" &&
    source.type !== "sawtooth" &&
    source.type !== "wavetable"
  )
    return source;

  let factor = 1;

  while (highestPitch(source.frequency) * factor > ceiling) factor /= 2;

  const lowered = { ...source, frequency: transpose(source.frequency, factor) };

  if (lowered.type !== "wavetable" && lowered.fm)
    lowered.fm = { ...lowered.fm, depth: lowered.fm.depth * fmScale };

  return lowered;
}

function tame(filter: Filter): Filter {
  if (filter.type === "iir") return filter;

  const tamed = { ...filter };

  if (tamed.type === "bandpass") tamed.frequency = Math.min(tamed.frequency, maximumBandCenter);
  if (tamed.resonance !== undefined) tamed.resonance = Math.min(tamed.resonance, maximumResonance);

  return tamed;
}

function softenLayer(layer: Layer): Layer {
  const filters = [layer.filter ?? []].flat().map(tame);
  const envelope = layer.envelope ?? { decay: 0.5 };

  return {
    ...layer,
    source: octaveDown(layer.source),
    filter: [...filters, ...lowpasses(layer.source)],
    envelope: {
      ...envelope,
      attack: Math.max(envelope.attack ?? 0, minimumAttack),
      decay: Math.max(envelope.decay, minimumDecay),
      release: Math.max(envelope.release ?? 0, minimumRelease),
    },
    gain: Math.min((layer.gain ?? 0.5) * gainScale, maximumGain),
  };
}

export function softenSound(sound: SoundDefinition): SoundDefinition {
  return isLayered(sound)
    ? { ...sound, layers: sound.layers.map(softenLayer) }
    : softenLayer(sound);
}

export function softenPatch(patch: SoundPatch): SoundPatch {
  return {
    ...patch,
    sounds: Object.fromEntries(
      Object.entries(patch.sounds).map(([name, sound]) => [name, softenSound(sound)]),
    ),
  };
}
