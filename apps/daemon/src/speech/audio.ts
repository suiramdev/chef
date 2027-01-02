export function samplesOf(audio: Buffer): Float32Array {
  const samples = new Float32Array(Math.floor(audio.length / 2));

  for (let index = 0; index < samples.length; index++)
    samples[index] = audio.readInt16LE(index * 2) / 32_768;

  return samples;
}

export function pcmOf(samples: Float32Array): Buffer {
  const audio = Buffer.alloc(samples.length * 2);

  samples.forEach((sample, index) =>
    audio.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), index * 2),
  );

  return audio;
}

export function wavOf(audio: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + audio.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(audio.length, 40);

  return Buffer.concat([header, audio]);
}
