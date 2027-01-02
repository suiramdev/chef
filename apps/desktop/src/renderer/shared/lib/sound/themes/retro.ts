import { defineTheme, glass } from "@anaarsonist/ruido";
import { noise, tick, tone } from "@anaarsonist/ruido/layers";
import { saturate } from "@anaarsonist/ruido/effects";

const crunch = saturate({ drive: 2.5, tone: 3000 });

export const retro = defineTheme({
  name: "retro",
  extends: glass,
  space: null,
  cues: {
    tap: {
      gain: 1.3,
      vary: { pitch: 0.006, level: 0.08 },
      layers: [
        tone({ frequency: 1046.5, waveform: "square", attack: 0.001, decay: 0.09, peak: 0.1, filter: { frequency: 3200, q: 0.7 } }),
        tick(4000, { decay: 0.003, peak: 0.16, from: "normal" }),
        tone({ frequency: 523.25, waveform: "triangle", attack: 0.001, decay: 0.1, peak: 0.1, from: "strong" }),
      ],
    },
    type: {
      gain: 1.35,
      minInterval: 0.035,
      vary: { pitch: 0.04, level: 0.15 },
      layers: [
        tone({ frequency: 1567.98, waveform: "square", attack: 0.001, decay: 0.03, peak: 0.1, filter: { frequency: 3600, q: 0.7 } }),
        noise({ type: "bandpass", frequency: 5000, q: 1, attack: 0.001, decay: 0.004, peak: 0.12, from: "normal" }),
        tone({ frequency: 196, waveform: "triangle", attack: 0.001, decay: 0.03, peak: 0.07, from: "strong" }),
      ],
    },
    select: {
      gain: 1.56,
      vary: { pitch: 0.006, level: 0.06 },
      layers: [
        tone({ frequency: 1318.51, waveform: "square", attack: 0.001, decay: 0.06, peak: 0.1, filter: { frequency: 3400, q: 0.7 } }),
        tone({ frequency: 659.25, waveform: "triangle", attack: 0.001, decay: 0.07, peak: 0.1, from: "strong" }),
      ],
    },
    toggle: {
      gain: 1.26,
      layers: [
        tone({ frequency: 659.25, waveform: "square", attack: 0.001, decay: 0.05, peak: 0.1, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 987.77, waveform: "square", attack: 0.001, decay: 0.06, peak: 0.09, offset: 0.04, filter: { frequency: 2800, q: 0.7 } }),
        tick(3600, { decay: 0.003, peak: 0.12, from: "normal" }),
        tone({ frequency: 164.81, waveform: "triangle", attack: 0.001, decay: 0.06, peak: 0.08, from: "strong" }),
      ],
    },
    open: {
      gain: 2.42,
      layers: [
        tone({ frequency: 523.25, waveform: "square", attack: 0.001, decay: 0.05, peak: 0.045, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 659.25, waveform: "square", attack: 0.001, decay: 0.05, peak: 0.045, offset: 0.045, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 783.99, waveform: "square", attack: 0.001, decay: 0.09, peak: 0.045, offset: 0.09, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 1046.5, waveform: "square", attack: 0.001, decay: 0.12, peak: 0.04, offset: 0.135, filter: { frequency: 3200, q: 0.7 }, from: "strong" }),
      ],
    },
    close: {
      gain: 2.32,
      layers: [
        tone({ frequency: 783.99, waveform: "square", attack: 0.001, decay: 0.045, peak: 0.045, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 659.25, waveform: "square", attack: 0.001, decay: 0.045, peak: 0.045, offset: 0.04, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 523.25, waveform: "square", attack: 0.001, decay: 0.07, peak: 0.045, offset: 0.08, filter: { frequency: 2800, q: 0.7 } }),
        tone({ frequency: 130.81, waveform: "triangle", attack: 0.001, decay: 0.08, peak: 0.04, offset: 0.08, from: "strong" }),
      ],
    },
    success: {
      gain: 2.57,
      retrigger: "stack",
      layers: [
        tone({ frequency: 523.25, waveform: "square", attack: 0.001, decay: 0.07, peak: 0.045, filter: { frequency: 3000, q: 0.7 } }),
        tone({ frequency: 659.25, waveform: "square", attack: 0.001, decay: 0.07, peak: 0.045, offset: 0.06, filter: { frequency: 3000, q: 0.7 } }),
        tone({ frequency: 783.99, waveform: "square", attack: 0.001, decay: 0.07, peak: 0.045, offset: 0.12, filter: { frequency: 3000, q: 0.7 } }),
        tone({ frequency: 1046.5, waveform: "square", attack: 0.001, decay: 0.32, peak: 0.045, offset: 0.18, filter: { frequency: 3400, q: 0.7 }, vibrato: { rate: 7, depth: 12, delay: 0.1 } }),
        tone({ frequency: 1318.51, waveform: "triangle", attack: 0.001, decay: 0.3, peak: 0.03, offset: 0.24, from: "normal" }),
        tone({ frequency: 130.81, waveform: "triangle", attack: 0.002, decay: 0.4, peak: 0.03, offset: 0.18, from: "strong" }),
      ],
    },
    warning: {
      gain: 3.48,
      layers: [
        tone({ frequency: 783.99, waveform: "square", attack: 0.001, decay: 0.1, peak: 0.05, filter: { frequency: 2600, q: 0.7 } }),
        tone({ frequency: 783.99, waveform: "square", attack: 0.001, decay: 0.12, peak: 0.05, offset: 0.14, filter: { frequency: 2600, q: 0.7 }, from: "normal" }),
        tone({ frequency: 196, waveform: "triangle", attack: 0.001, decay: 0.2, peak: 0.03, offset: 0.14, from: "strong" }),
      ],
    },
    error: {
      gain: 1.45,
      effects: [crunch],
      layers: [
        tone({ frequency: 293.66, glideTo: 146.83, glideTime: 0.18, waveform: "sawtooth", attack: 0.002, decay: 0.22, peak: 0.06, filter: { frequency: 2000, q: 1 } }),
        tone({ frequency: 220, glideTo: 110, glideTime: 0.2, waveform: "square", attack: 0.002, decay: 0.26, peak: 0.05, offset: 0.1, filter: { frequency: 1600, q: 1 } }),
        noise({ type: "lowpass", frequency: 900, attack: 0.001, decay: 0.04, peak: 0.12, from: "normal" }),
        tone({ frequency: 73.42, waveform: "triangle", attack: 0.003, decay: 0.3, peak: 0.04, offset: 0.1, from: "strong" }),
      ],
    },
    notify: {
      gain: 2.28,
      retrigger: "stack",
      layers: [
        tone({ frequency: 1318.51, waveform: "square", attack: 0.001, decay: 0.08, peak: 0.04, filter: { frequency: 3600, q: 0.7 } }),
        tone({ frequency: 1567.98, waveform: "square", attack: 0.001, decay: 0.4, peak: 0.04, offset: 0.07, filter: { frequency: 3600, q: 0.7 }, vibrato: { rate: 7, depth: 10, delay: 0.12 } }),
        tone({ frequency: 783.99, waveform: "triangle", attack: 0.001, decay: 0.35, peak: 0.04, offset: 0.07, from: "normal" }),
        tone({ frequency: 196, waveform: "triangle", attack: 0.002, decay: 0.4, peak: 0.03, offset: 0.07, from: "strong" }),
      ],
    },
    loading: {
      gain: 1.86,
      minInterval: 0,
      layers: [
        tone({ frequency: 261.63, waveform: "square", attack: 0.05, decay: 0.2, sustain: 0.7, release: 0.2, hold: 1.2, peak: 0.03, tremolo: { rate: 8, depth: 0.9 }, filter: { frequency: 1400, q: 0.7 } }),
        tone({ frequency: 392, waveform: "triangle", attack: 0.05, decay: 0.2, sustain: 0.7, release: 0.2, hold: 1.2, peak: 0.04, tremolo: { rate: 8, depth: 0.9, delay: 0.06 } }),
        tone({ frequency: 523.25, waveform: "square", attack: 0.1, decay: 0.2, sustain: 0.6, release: 0.2, hold: 1.2, peak: 0.012, tremolo: { rate: 16, depth: 0.9 }, filter: { frequency: 2000, q: 0.7 }, from: "normal" }),
        tone({ frequency: 130.81, waveform: "triangle", attack: 0.08, decay: 0.3, sustain: 0.7, release: 0.3, hold: 1.2, peak: 0.03, from: "strong" }),
      ],
    },
  },
});
