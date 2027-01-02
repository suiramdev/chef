import { defineTheme, glass } from "@anaarsonist/ruido";
import { air, click, fm, knock, struck, thud, tick, tone } from "@anaarsonist/ruido/layers";
import { reverb } from "@anaarsonist/ruido/effects";

export const brass = defineTheme({
  name: "brass",
  extends: glass,
  space: reverb({ decay: 1.4, predelay: 0.02, damping: 0.45, tone: 5200, mix: 0.12 }),
  cues: {
    tap: {
      gain: 1.38,
      room: 0.5,
      vary: { pitch: 0.008, level: 0.1 },
      layers: [
        struck({ frequency: 1174.66, material: "bell", decay: 0.14, peak: 0.08, hardness: 3000, contact: 0.05 }),
        tick(5200, { decay: 0.004, peak: 0.1, from: "normal" }),
        knock(294, { decay: 0.03, peak: 0.12, from: "strong" }),
      ],
    },
    type: {
      gain: 3.5,
      room: 0.4,
      minInterval: 0.035,
      vary: { pitch: 0.05, level: 0.2 },
      layers: [
        tick(3200, { q: 2, decay: 0.006, peak: 0.3 }),
        fm({ frequency: 2349.32, ratio: 3.5, index: 1.5, indexTo: 0, indexTime: 0.01, attack: 0.001, decay: 0.02, peak: 0.04, from: "normal" }),
        knock(300, { decay: 0.02, peak: 0.04, from: "strong" }),
      ],
    },
    select: {
      gain: 2.05,
      room: 0.5,
      vary: { pitch: 0.008, level: 0.08 },
      layers: [
        struck({ frequency: 1760, material: "bell", decay: 0.07, peak: 0.07, hardness: 2600, contact: 0.04 }),
        knock(440, { decay: 0.02, peak: 0.1, from: "strong" }),
      ],
    },
    toggle: {
      gain: 1.17,
      room: 0.5,
      layers: [
        click(2400, { peak: 0.25 }),
        knock(370, { decay: 0.03, peak: 0.2 }),
        struck({ frequency: 1479.98, material: "bell", decay: 0.08, peak: 0.05, offset: 0.02, hardness: 0, from: "normal" }),
        knock(185, { decay: 0.04, peak: 0.16, from: "strong" }),
      ],
    },
    open: {
      gain: 0.99,
      room: 1.4,
      layers: [
        air(900, 3600, { attack: 0.03, decay: 0.18, peak: 0.14 }),
        struck({ frequency: 880, material: "bell", decay: 0.5, peak: 0.06, offset: 0.05, hardness: 2000, contact: 0.03 }),
        struck({ frequency: 1174.66, material: "bell", decay: 0.5, peak: 0.04, offset: 0.12, hardness: 0, from: "strong" }),
      ],
    },
    close: {
      gain: 1.12,
      layers: [
        air(3200, 800, { attack: 0.01, decay: 0.16, peak: 0.13 }),
        struck({ frequency: 587.33, material: "bell", decay: 0.22, peak: 0.07, offset: 0.03, hardness: 1600, contact: 0.03 }),
        thud(240, { decay: 0.06, peak: 0.2, offset: 0.03, from: "strong" }),
      ],
    },
    success: {
      gain: 1.27,
      room: 2,
      retrigger: "stack",
      layers: [
        struck({ frequency: 880, material: "bell", decay: 1.1, peak: 0.07, hardness: 2400, contact: 0.04 }),
        struck({ frequency: 1174.66, material: "bell", decay: 1.2, peak: 0.06, offset: 0.09, hardness: 0 }),
        struck({ frequency: 1479.98, material: "bell", decay: 1.3, peak: 0.045, offset: 0.18, hardness: 0, from: "normal" }),
        fm({ frequency: 293.66, ratio: 1, index: 0.6, attack: 0.03, decay: 1.2, peak: 0.03, from: "strong" }),
      ],
    },
    warning: {
      gain: 1.82,
      room: 1.5,
      layers: [
        fm({ frequency: 739.99, ratio: 1.41, index: 2.2, indexTo: 0.3, indexTime: 0.2, decay: 0.4, peak: 0.07 }),
        fm({ frequency: 739.99, ratio: 1.41, index: 2.2, indexTo: 0.3, indexTime: 0.2, decay: 0.45, peak: 0.055, offset: 0.15, from: "normal" }),
        struck({ frequency: 369.99, material: "bell", decay: 0.5, peak: 0.05, offset: 0.15, hardness: 0, from: "strong" }),
      ],
    },
    error: {
      gain: 1.06,
      layers: [
        struck({ frequency: 369.99, material: "metal", decay: 0.2, peak: 0.12, hardness: 1400, contact: 0.06 }),
        struck({ frequency: 311.13, material: "metal", decay: 0.28, peak: 0.12, offset: 0.1, hardness: 1400, contact: 0.06 }),
        thud(320, { decay: 0.05, peak: 0.16, from: "normal" }),
        tone({ frequency: 155.56, attack: 0.005, decay: 0.35, peak: 0.08, offset: 0.1, from: "strong" }),
      ],
    },
    notify: {
      gain: 1.17,
      room: 2.4,
      retrigger: "stack",
      layers: [
        struck({ frequency: 1760, material: "bell", decay: 1.8, peak: 0.06, hardness: 2600, contact: 0.03, shimmer: 6 }),
        struck({ frequency: 1760, material: "bell", decay: 1.6, peak: 0.04, offset: 0.22, hardness: 2000, contact: 0.02, from: "normal" }),
        struck({ frequency: 880, material: "bell", decay: 2, peak: 0.04, hardness: 0, from: "strong" }),
      ],
    },
    loading: {
      gain: 2.21,
      room: 1.6,
      minInterval: 0,
      layers: [
        fm({ frequency: 293.66, ratio: 2, index: 0.8, attack: 0.4, decay: 0.4, sustain: 0.7, release: 0.8, hold: 1.2, peak: 0.04, tremolo: { rate: 2.2, depth: 0.35 } }),
        fm({ frequency: 440, ratio: 3, index: 0.5, attack: 0.5, decay: 0.4, sustain: 0.6, release: 0.9, hold: 1.2, peak: 0.025, tremolo: { rate: 3.1, depth: 0.4, delay: 0.1 } }),
        tone({ frequency: 880, attack: 0.6, decay: 0.4, sustain: 0.5, release: 0.9, hold: 1.2, peak: 0.012, from: "normal" }),
        tone({ frequency: 146.83, attack: 0.6, decay: 0.5, sustain: 0.7, release: 0.9, hold: 1.2, peak: 0.02, from: "strong" }),
      ],
    },
  },
});
