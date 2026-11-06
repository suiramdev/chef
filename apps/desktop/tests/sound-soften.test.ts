/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test";

import * as patches from "../src/renderer/shared/lib/sound/patches";
import {
  highestPitch,
  softenPatch,
  softenSound,
  soundLayers as layers,
} from "../src/renderer/shared/lib/sound/soften";

describe("softenSound", () => {
  test("drops bright tones by octaves and keeps sweeps in shape", () => {
    const [steady] = layers(
      softenSound({ source: { type: "sine", frequency: 3136 }, envelope: { decay: 0.01 } }),
    );

    const [sweep] = layers(
      softenSound({
        source: { type: "square", frequency: { start: 440, end: 1320 } },
        envelope: { decay: 0.1 },
      }),
    );

    expect(steady?.source).toEqual({ type: "sine", frequency: 784 });
    expect(sweep?.source).toEqual({ type: "square", frequency: { start: 220, end: 660 } });
  });

  test("rounds off the envelope, adds a lowpass, and lowers gain", () => {
    const [layer] = layers(
      softenSound({
        source: { type: "noise", color: "white" },
        filter: { type: "bandpass", frequency: 4000, resonance: 3 },
        envelope: { attack: 0, decay: 0.015, sustain: 0, release: 0.005 },
        gain: 0.12,
      }),
    );

    expect(layer?.envelope).toEqual({ attack: 0.004, decay: 0.035, sustain: 0, release: 0.03 });
    expect(layer?.filter).toEqual([
      { type: "bandpass", frequency: 2000, resonance: 1.5 },
      { type: "lowpass", frequency: 1800, resonance: 0.5 },
      { type: "lowpass", frequency: 1800, resonance: 0.5 },
    ]);

    expect(layer?.gain).toBeCloseTo(0.09);
  });
});

test.each(Object.entries(patches))("every %s sound ends up gentle", (_, module) => {
  for (const sound of Object.values(softenPatch(module._patch).sounds)) {
    for (const layer of layers(sound)) {
      const { source, envelope } = layer;

      if (
        source.type !== "noise" &&
        source.type !== "sample" &&
        source.type !== "stream" &&
        source.type !== "constant"
      )
        expect(highestPitch(source.frequency)).toBeLessThanOrEqual(1200);

      expect(envelope?.attack).toBeGreaterThanOrEqual(0.004);
      expect(layer.gain).toBeLessThanOrEqual(0.15);
    }
  }
});
