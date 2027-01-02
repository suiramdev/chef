import { defineTheme, glass } from "@anaarsonist/ruido";
import { air, knock, noise, struck, thud, tone } from "@anaarsonist/ruido/layers";
import { room } from "@anaarsonist/ruido/effects";

export const paper = defineTheme({
  name: "paper",
  extends: glass,
  space: room({ decay: 0.22, damping: 0.8, tone: 2400, mix: 0.06 }),
  cues: {
    tap: {
      gain: 1.82,
      vary: { pitch: 0.02, level: 0.14 },
      layers: [
        noise({ color: "pink", type: "bandpass", frequency: 2200, q: 0.9, attack: 0.004, decay: 0.05, peak: 0.9 }),
        knock(240, { decay: 0.028, peak: 0.06, from: "normal" }),
        noise({ color: "pink", type: "bandpass", frequency: 5200, q: 1.2, attack: 0.001, decay: 0.012, peak: 0.2, from: "normal" }),
        thud(170, { decay: 0.05, peak: 0.15, from: "strong" }),
      ],
    },
    type: {
      gain: 2.98,
      minInterval: 0.035,
      vary: { pitch: 0.09, level: 0.22 },
      layers: [
        noise({ color: "pink", type: "bandpass", frequency: 3400, q: 1.3, attack: 0.001, decay: 0.012, peak: 0.8 }),
        noise({ color: "brown", type: "bandpass", frequency: 900, q: 1.5, attack: 0.0015, decay: 0.022, peak: 0.35, from: "normal" }),
        knock(180, { decay: 0.02, peak: 0.04, from: "strong" }),
      ],
    },
    select: {
      gain: 3.18,
      vary: { pitch: 0.02, level: 0.1 },
      layers: [
        noise({ color: "pink", type: "bandpass", frequency: 2800, q: 1.8, attack: 0.003, decay: 0.032, peak: 0.8 }),
        noise({ color: "pink", type: "bandpass", frequency: 1500, q: 1.4, attack: 0.002, decay: 0.03, peak: 0.5, offset: 0.014, from: "normal" }),
        knock(300, { decay: 0.02, peak: 0.03, from: "strong" }),
      ],
    },
    toggle: {
      gain: 1.53,
      layers: [
        noise({ color: "pink", type: "bandpass", frequency: 1800, q: 1.6, attack: 0.001, decay: 0.016, peak: 0.5 }),
        knock(280, { decay: 0.03, peak: 0.16 }),
        noise({ color: "pink", type: "bandpass", frequency: 3200, q: 1.6, attack: 0.001, decay: 0.014, peak: 0.4, offset: 0.028, from: "normal" }),
        thud(150, { decay: 0.05, peak: 0.3, from: "strong" }),
      ],
    },
    open: {
      gain: 3.15,
      room: 1.4,
      layers: [
        air(500, 3000, { attack: 0.03, decay: 0.2, peak: 0.3 }),
        noise({ color: "pink", type: "bandpass", frequency: 3600, q: 1, attack: 0.004, decay: 0.04, peak: 0.3, offset: 0.15, from: "normal" }),
        struck({ frequency: 659.25, material: "wood", decay: 0.1, peak: 0.05, offset: 0.16, hardness: 0, from: "strong" }),
      ],
    },
    close: {
      gain: 3.84,
      layers: [
        air(2800, 450, { attack: 0.008, decay: 0.16, peak: 0.3 }),
        thud(240, { decay: 0.05, peak: 0.14, offset: 0.09, from: "normal" }),
        knock(160, { decay: 0.04, peak: 0.05, offset: 0.09, from: "strong" }),
      ],
    },
    success: {
      gain: 1.46,
      room: 1.6,
      retrigger: "stack",
      layers: [
        struck({ frequency: 587.33, material: "wood", decay: 0.22, peak: 0.1, hardness: 1100, contact: 0.05 }),
        struck({ frequency: 880, material: "wood", decay: 0.3, peak: 0.09, offset: 0.08, hardness: 1100, contact: 0.04 }),
        noise({ color: "pink", type: "bandpass", frequency: 2600, q: 0.9, attack: 0.004, decay: 0.05, peak: 0.12, from: "normal" }),
        struck({ frequency: 1174.66, material: "wood", decay: 0.3, peak: 0.06, offset: 0.16, hardness: 0, from: "strong" }),
      ],
    },
    warning: {
      gain: 1.8,
      room: 1.2,
      layers: [
        struck({ frequency: 659.25, material: "wood", decay: 0.16, peak: 0.1, hardness: 1300, contact: 0.06 }),
        struck({ frequency: 659.25, material: "wood", decay: 0.2, peak: 0.08, offset: 0.14, hardness: 1300, contact: 0.05, from: "normal" }),
        knock(220, { decay: 0.04, peak: 0.12, offset: 0.14, from: "strong" }),
      ],
    },
    error: {
      gain: 0.86,
      layers: [
        struck({ frequency: 277.18, material: "wood", decay: 0.2, peak: 0.16, hardness: 800, contact: 0.08 }),
        struck({ frequency: 233.08, material: "wood", decay: 0.28, peak: 0.16, offset: 0.1, hardness: 800, contact: 0.08 }),
        noise({ color: "pink", type: "lowpass", frequency: 1400, attack: 0.002, decay: 0.06, peak: 0.12, from: "normal" }),
        thud(130, { decay: 0.1, peak: 0.35, offset: 0.1, from: "strong" }),
      ],
    },
    notify: {
      gain: 1.62,
      room: 2,
      retrigger: "stack",
      layers: [
        struck({ frequency: 1174.66, material: "marimba", decay: 0.7, peak: 0.07, hardness: 1200, contact: 0.04 }),
        struck({ frequency: 1760, material: "marimba", decay: 0.7, peak: 0.05, offset: 0.1, hardness: 0, from: "normal" }),
        struck({ frequency: 587.33, material: "marimba", decay: 0.8, peak: 0.05, hardness: 0, from: "strong" }),
      ],
    },
    loading: {
      gain: 4.77,
      room: 1.2,
      minInterval: 0,
      layers: [
        noise({ color: "pink", type: "bandpass", frequency: 1800, q: 0.7, attack: 0.35, decay: 0.3, sustain: 0.7, release: 0.5, hold: 1.2, peak: 0.12, tremolo: { rate: 3.1, depth: 0.6 } }),
        noise({ color: "brown", type: "lowpass", frequency: 700, attack: 0.45, decay: 0.3, sustain: 0.7, release: 0.6, hold: 1.2, peak: 0.035, tremolo: { rate: 1.9, depth: 0.4 }, from: "normal" }),
        tone({ frequency: 146.83, attack: 0.5, decay: 0.4, sustain: 0.7, release: 0.7, hold: 1.2, peak: 0.012, from: "strong" }),
      ],
    },
  },
});
