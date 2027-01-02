import { defineTheme, glass } from "@anaarsonist/ruido";
import { air, knock, noise, thud, tone } from "@anaarsonist/ruido/layers";
import { echo, reverb } from "@anaarsonist/ruido/effects";

const ripple = echo({ time: 0.11, feedback: 0.28, tone: 2800, mix: 0.14 });

export const drop = defineTheme({
  name: "drop",
  extends: glass,
  space: reverb({ decay: 0.9, predelay: 0.015, damping: 0.35, tone: 5200, mix: 0.14 }),
  cues: {
    tap: {
      gain: 1.18,
      room: 0.6,
      vary: { pitch: 0.03, level: 0.12 },
      layers: [
        tone({ frequency: 620, glideTo: 1240, glideTime: 0.035, attack: 0.002, decay: 0.075, peak: 0.12 }),
        knock(310, { decay: 0.03, peak: 0.14, from: "normal" }),
        tone({ frequency: 310, glideTo: 620, glideTime: 0.04, attack: 0.002, decay: 0.09, peak: 0.09, from: "strong" }),
      ],
    },
    type: {
      gain: 1.82,
      room: 0.5,
      minInterval: 0.035,
      vary: { pitch: 0.1, level: 0.2 },
      layers: [
        tone({ frequency: 1100, glideTo: 1800, glideTime: 0.012, attack: 0.001, decay: 0.025, peak: 0.1 }),
        noise({ color: "pink", type: "bandpass", frequency: 2600, q: 1.2, attack: 0.001, decay: 0.006, peak: 0.1, from: "normal" }),
        knock(260, { decay: 0.02, peak: 0.1, from: "strong" }),
      ],
    },
    select: {
      gain: 1.67,
      room: 0.6,
      vary: { pitch: 0.02, level: 0.08 },
      layers: [
        tone({ frequency: 880, glideTo: 1320, glideTime: 0.02, attack: 0.0015, decay: 0.05, peak: 0.12 }),
        knock(440, { decay: 0.02, peak: 0.1, from: "strong" }),
      ],
    },
    toggle: {
      gain: 1.1,
      room: 0.6,
      layers: [
        tone({ frequency: 500, glideTo: 800, glideTime: 0.02, attack: 0.0015, decay: 0.04, peak: 0.14 }),
        tone({ frequency: 800, glideTo: 1300, glideTime: 0.02, attack: 0.0015, decay: 0.045, peak: 0.1, offset: 0.035 }),
        knock(250, { decay: 0.03, peak: 0.12, from: "normal" }),
        knock(125, { decay: 0.04, peak: 0.14, from: "strong" }),
      ],
    },
    open: {
      gain: 1.48,
      room: 1.4,
      layers: [
        tone({ frequency: 440, glideTo: 880, glideTime: 0.04, attack: 0.002, decay: 0.09, peak: 0.09 }),
        tone({ frequency: 660, glideTo: 1320, glideTime: 0.04, attack: 0.002, decay: 0.1, peak: 0.08, offset: 0.06 }),
        tone({ frequency: 880, glideTo: 1760, glideTime: 0.04, attack: 0.002, decay: 0.12, peak: 0.06, offset: 0.12, from: "normal" }),
        air(500, 2400, { attack: 0.03, decay: 0.2, peak: 0.08, from: "strong" }),
      ],
    },
    close: {
      gain: 1.49,
      layers: [
        tone({ frequency: 1320, glideTo: 660, glideTime: 0.05, attack: 0.002, decay: 0.09, peak: 0.09 }),
        tone({ frequency: 880, glideTo: 440, glideTime: 0.05, attack: 0.002, decay: 0.1, peak: 0.08, offset: 0.06 }),
        thud(220, { decay: 0.06, peak: 0.2, offset: 0.1, from: "strong" }),
      ],
    },
    success: {
      gain: 1.67,
      room: 1.6,
      retrigger: "stack",
      effects: [ripple],
      layers: [
        tone({ frequency: 783.99, glideTo: 1046.5, glideTime: 0.03, attack: 0.002, decay: 0.35, peak: 0.08 }),
        tone({ frequency: 1174.66, glideTo: 1567.98, glideTime: 0.03, attack: 0.002, decay: 0.4, peak: 0.07, offset: 0.09 }),
        tone({ frequency: 1567.98, glideTo: 2093, glideTime: 0.03, attack: 0.002, decay: 0.45, peak: 0.05, offset: 0.18, from: "normal" }),
        tone({ frequency: 523.25, attack: 0.02, decay: 0.5, peak: 0.04, from: "strong" }),
      ],
    },
    warning: {
      gain: 1.65,
      effects: [ripple],
      layers: [
        tone({ frequency: 700, glideTo: 880, glideTime: 0.03, attack: 0.002, decay: 0.2, peak: 0.1 }),
        tone({ frequency: 700, glideTo: 880, glideTime: 0.03, attack: 0.002, decay: 0.22, peak: 0.08, offset: 0.15, from: "normal" }),
        knock(220, { decay: 0.05, peak: 0.14, offset: 0.15, from: "strong" }),
      ],
    },
    error: {
      gain: 1.02,
      layers: [
        tone({ frequency: 392, glideTo: 311.13, glideTime: 0.08, attack: 0.003, decay: 0.2, peak: 0.14 }),
        tone({ frequency: 311.13, glideTo: 233.08, glideTime: 0.1, attack: 0.003, decay: 0.26, peak: 0.14, offset: 0.11 }),
        noise({ color: "brown", type: "lowpass", frequency: 500, attack: 0.002, decay: 0.06, peak: 0.2, from: "normal" }),
        tone({ frequency: 116.54, attack: 0.005, decay: 0.3, peak: 0.1, offset: 0.11, from: "strong" }),
      ],
    },
    notify: {
      gain: 1.66,
      room: 2,
      retrigger: "stack",
      effects: [ripple],
      layers: [
        tone({ frequency: 1318.51, glideTo: 1760, glideTime: 0.03, attack: 0.002, decay: 0.6, peak: 0.07 }),
        tone({ frequency: 1975.53, glideTo: 2637.02, glideTime: 0.03, attack: 0.002, decay: 0.6, peak: 0.045, offset: 0.1, from: "normal" }),
        tone({ frequency: 880, attack: 0.01, decay: 0.7, peak: 0.04, from: "strong" }),
      ],
    },
    loading: {
      gain: 1.18,
      room: 1.5,
      minInterval: 0,
      layers: [
        tone({ frequency: 261.63, attack: 0.4, decay: 0.4, sustain: 0.6, release: 0.7, hold: 1.2, peak: 0.04, vibrato: { rate: 5.5, depth: 30 }, tremolo: { rate: 2.7, depth: 0.5 } }),
        tone({ frequency: 392, attack: 0.5, decay: 0.4, sustain: 0.5, release: 0.8, hold: 1.2, peak: 0.025, vibrato: { rate: 6.3, depth: 40 }, tremolo: { rate: 3.4, depth: 0.6 } }),
        noise({ color: "brown", type: "lowpass", frequency: 500, attack: 0.4, decay: 0.3, sustain: 0.8, release: 0.6, hold: 1.2, peak: 0.1, tremolo: { rate: 1.3, depth: 0.4 }, from: "normal" }),
        tone({ frequency: 130.81, attack: 0.6, decay: 0.5, sustain: 0.7, release: 0.9, hold: 1.2, peak: 0.04, from: "strong" }),
      ],
    },
  },
});
