import { speechSampleRate } from "@chef/protocol";

const windowSize = 400;
const hop = 160;
const bins = windowSize / 2 + 1;
const bands = 80;
const seconds = 8;
const samplesNeeded = seconds * speechSampleRate;
const frames = samplesNeeded / hop;
const side = Math.sqrt(windowSize);

const cosines = Float64Array.from({ length: windowSize }, (_, index) =>
  Math.cos((2 * Math.PI * index) / windowSize),
);

const sines = Float64Array.from({ length: windowSize }, (_, index) =>
  Math.sin((2 * Math.PI * index) / windowSize),
);

const hann = cosines.map((cosine) => 0.5 - 0.5 * cosine);

const melOf = (hertz: number) =>
  hertz < 1000 ? (hertz * 3) / 200 : 15 + (Math.log(hertz / 1000) * 27) / Math.log(6.4);

const hertzOf = (mel: number) =>
  mel < 15 ? (mel * 200) / 3 : 1000 * Math.exp(((mel - 15) * Math.log(6.4)) / 27);

const edges = Array.from({ length: bands + 2 }, (_, index) =>
  hertzOf((melOf(speechSampleRate / 2) * index) / (bands + 1)),
);

const filters = Array.from({ length: bands }, (_, band) => {
  const [low = 0, middle = 0, high = 0] = edges.slice(band, band + 3);

  return Array.from({ length: bins }, (_unused, bin) => {
    const hertz = (bin * speechSampleRate) / windowSize;
    const share = Math.min((hertz - low) / (middle - low), (high - hertz) / (high - middle));

    return { bin, weight: (Math.max(0, share) * 2) / (high - low) };
  }).filter(({ weight }) => weight > 0);
});

const real = new Float64Array(windowSize);
const imaginary = new Float64Array(windowSize);

function powersOf(samples: Float64Array, powers: Float64Array): void {
  for (let row = 0; row < side; row++)
    for (let column = 0; column < side; column++) {
      let a = 0;
      let b = 0;

      for (let index = 0; index < side; index++) {
        const sample = samples[row + side * index]!;
        const turn = (side * index * column) % windowSize;

        a += sample * cosines[turn]!;
        b -= sample * sines[turn]!;
      }

      const twist = row * column;

      real[row * side + column] = a * cosines[twist]! + b * sines[twist]!;
      imaginary[row * side + column] = b * cosines[twist]! - a * sines[twist]!;
    }

  for (let bin = 0; bin < bins; bin++) {
    const column = bin % side;
    const step = side * Math.floor(bin / side);
    let a = 0;
    let b = 0;

    for (let row = 0; row < side; row++) {
      const turn = (row * step) % windowSize;
      const x = real[row * side + column]!;
      const y = imaginary[row * side + column]!;

      a += x * cosines[turn]! + y * sines[turn]!;
      b += y * cosines[turn]! - x * sines[turn]!;
    }

    powers[bin] = a * a + b * b;
  }
}

function levelled(speech: Float32Array): Float64Array {
  const last = speech.subarray(-samplesNeeded);
  const audio = new Float64Array(samplesNeeded);

  audio.set(last, samplesNeeded - last.length);

  const mean = audio.reduce((sum, sample) => sum + sample, 0) / audio.length;
  const variance = audio.reduce((sum, sample) => sum + (sample - mean) ** 2, 0) / audio.length;
  const deviation = Math.sqrt(variance + 1e-7);

  return audio.map((sample) => (sample - mean) / deviation);
}

export function whisperFeatures(speech: Float32Array): Float32Array {
  const audio = levelled(speech);
  const features = new Float32Array(bands * frames);
  const window = new Float64Array(windowSize);
  const powers = new Float64Array(bins);
  let loudest = -Infinity;

  for (let frame = 0; frame < frames; frame++) {
    for (let index = 0; index < windowSize; index++) {
      const at = Math.abs(frame * hop + index - windowSize / 2);
      const mirrored = at < samplesNeeded ? at : 2 * samplesNeeded - 2 - at;

      window[index] = audio[mirrored]! * hann[index]!;
    }

    powersOf(window, powers);

    for (const [band, filter] of filters.entries()) {
      const energy = filter.reduce((sum, { bin, weight }) => sum + powers[bin]! * weight, 0);
      const level = Math.log10(Math.max(energy, 1e-10));

      features[band * frames + frame] = level;
      loudest = Math.max(loudest, level);
    }
  }

  return features.map((level) => (Math.max(level, loudest - 8) + 4) / 4);
}

export const whisperShape = [1, bands, frames] as const;
