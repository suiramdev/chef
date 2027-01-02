const silentDecibels = -50;
const loudDecibels = -14;
const fall = 0.82;

export function loudnessOf(node: AudioNode): () => number {
  const analyser = new AnalyserNode(node.context, { fftSize: 1024 });
  const samples = new Float32Array(analyser.fftSize);
  let shown = 0;

  node.connect(analyser);

  return () => {
    analyser.getFloatTimeDomainData(samples);

    const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
    const decibels = 10 * Math.log10(Math.max(power, 1e-10));
    const level = (decibels - silentDecibels) / (loudDecibels - silentDecibels);

    shown = Math.max(Math.min(1, Math.max(0, level)), shown * fall);

    return shown;
  };
}
