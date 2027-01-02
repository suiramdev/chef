import { defineTheme, glass } from "@anaarsonist/ruido";
import { air, knock, noise, struck, thud, tone } from "@anaarsonist/ruido/layers";
import { reverb } from "@anaarsonist/ruido/effects";

export const felt = defineTheme({
  name: "felt",
  extends: glass,
  space: reverb({ decay: 0.7, predelay: 0.012, damping: 0.7, tone: 2600, mix: 0.12 }),
  cues: {
    tap: {
      gain: 0.99,
      vary: { pitch: 0.01, level: 0.1 },
      layers: [
        struck({ frequency: 698.46, material: "marimba", attack: 0.006, decay: 0.16, peak: 0.1, hardness: 700, contact: 0.03 }),
        tone({ frequency: 349.23, attack: 0.008, decay: 0.12, peak: 0.05, from: "normal" }),
        knock(175, { attack: 0.004, decay: 0.05, peak: 0.12, from: "strong" }),
      ],
    },
    type: {
      gain: 1.11,
      minInterval: 0.035,
      vary: { pitch: 0.06, level: 0.2 },
      layers: [
        noise({ color: "pink", type: "bandpass", frequency: 800, q: 1.2, attack: 0.002, decay: 0.022, peak: 1 }),
        knock(230, { attack: 0.002, decay: 0.022, peak: 0.07, from: "normal" }),
        tone({ frequency: 698.46, attack: 0.003, decay: 0.03, peak: 0.03, from: "strong" }),
      ],
    },
    select: {
      gain: 1.46,
      vary: { pitch: 0.008, level: 0.08 },
      layers: [
        struck({ frequency: 880, material: "marimba", attack: 0.005, decay: 0.08, peak: 0.1, hardness: 600, contact: 0.02 }),
        knock(220, { attack: 0.003, decay: 0.03, peak: 0.1, from: "strong" }),
      ],
    },
    toggle: {
      gain: 0.81,
      layers: [
        knock(262, { attack: 0.003, decay: 0.04, peak: 0.22 }),
        struck({ frequency: 523.25, material: "marimba", attack: 0.005, decay: 0.07, peak: 0.08, offset: 0.03, hardness: 0 }),
        noise({ color: "brown", type: "lowpass", frequency: 1000, attack: 0.002, decay: 0.02, peak: 0.3, from: "normal" }),
        thud(140, { decay: 0.05, peak: 0.3, from: "strong" }),
      ],
    },
    open: {
      gain: 1,
      room: 1.4,
      layers: [
        air(300, 1400, { attack: 0.04, decay: 0.2, peak: 0.2, color: "brown" }),
        struck({ frequency: 523.25, material: "marimba", attack: 0.008, decay: 0.3, peak: 0.07, offset: 0.05, hardness: 0 }),
        struck({ frequency: 698.46, material: "marimba", attack: 0.008, decay: 0.35, peak: 0.06, offset: 0.12, hardness: 0, from: "normal" }),
        tone({ frequency: 261.63, attack: 0.02, decay: 0.3, peak: 0.04, offset: 0.05, from: "strong" }),
      ],
    },
    close: {
      gain: 1.05,
      layers: [
        air(1300, 300, { attack: 0.01, decay: 0.16, peak: 0.2, color: "brown" }),
        struck({ frequency: 440, material: "marimba", attack: 0.008, decay: 0.2, peak: 0.08, offset: 0.03, hardness: 0 }),
        thud(160, { decay: 0.07, peak: 0.25, offset: 0.03, from: "strong" }),
      ],
    },
    success: {
      gain: 1.08,
      room: 1.8,
      retrigger: "stack",
      layers: [
        struck({ frequency: 523.25, material: "marimba", attack: 0.006, decay: 0.8, peak: 0.09, hardness: 700, contact: 0.03 }),
        struck({ frequency: 698.46, material: "marimba", attack: 0.006, decay: 0.85, peak: 0.08, offset: 0.08, hardness: 0 }),
        struck({ frequency: 880, material: "marimba", attack: 0.006, decay: 0.9, peak: 0.07, offset: 0.16, hardness: 0, from: "normal" }),
        tone({ frequency: 174.61, attack: 0.04, decay: 0.9, peak: 0.04, from: "strong" }),
      ],
    },
    warning: {
      gain: 1.2,
      room: 1.4,
      layers: [
        struck({ frequency: 440, material: "marimba", attack: 0.006, decay: 0.4, peak: 0.1, hardness: 800, contact: 0.04 }),
        struck({ frequency: 440, material: "marimba", attack: 0.006, decay: 0.45, peak: 0.08, offset: 0.15, hardness: 0, from: "normal" }),
        tone({ frequency: 220, attack: 0.01, decay: 0.4, peak: 0.05, offset: 0.15, from: "strong" }),
      ],
    },
    error: {
      gain: 0.93,
      layers: [
        struck({ frequency: 349.23, material: "marimba", attack: 0.006, decay: 0.26, peak: 0.13, hardness: 600, contact: 0.05 }),
        struck({ frequency: 293.66, material: "marimba", attack: 0.006, decay: 0.34, peak: 0.13, offset: 0.1, hardness: 0 }),
        thud(300, { decay: 0.05, peak: 0.16, from: "normal" }),
        tone({ frequency: 146.83, attack: 0.008, decay: 0.4, peak: 0.08, offset: 0.1, from: "strong" }),
      ],
    },
    notify: {
      gain: 1.4,
      room: 2.2,
      retrigger: "stack",
      layers: [
        struck({ frequency: 1046.5, material: "marimba", attack: 0.006, decay: 1, peak: 0.07, hardness: 900, contact: 0.03 }),
        struck({ frequency: 1567.98, material: "marimba", attack: 0.006, decay: 1, peak: 0.05, offset: 0.1, hardness: 0, from: "normal" }),
        tone({ frequency: 523.25, attack: 0.03, decay: 1.1, peak: 0.035, from: "strong" }),
      ],
    },
    loading: {
      gain: 1.21,
      room: 1.4,
      minInterval: 0,
      layers: [
        tone({ frequency: 174.61, waveform: "triangle", attack: 0.4, decay: 0.4, sustain: 0.7, release: 0.7, hold: 1.2, peak: 0.04, tremolo: { rate: 2.6, depth: 0.3 }, filter: { frequency: 800, q: 0.5 } }),
        tone({ frequency: 261.63, waveform: "triangle", detune: -4, attack: 0.5, decay: 0.4, sustain: 0.6, release: 0.8, hold: 1.2, peak: 0.05, tremolo: { rate: 1.9, depth: 0.35 }, filter: { frequency: 1000, q: 0.5 } }),
        tone({ frequency: 349.23, attack: 0.6, decay: 0.4, sustain: 0.5, release: 0.8, hold: 1.2, peak: 0.03, from: "normal" }),
        tone({ frequency: 87.31, attack: 0.6, decay: 0.5, sustain: 0.7, release: 0.9, hold: 1.2, peak: 0.04, from: "strong" }),
      ],
    },
  },
});
