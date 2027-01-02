import { speechSampleRate } from "@chef/protocol";

import { loudnessOf } from "./loudness";

export class MicrophoneError extends Error {}

export class CallError extends Error {}

export type Microphone = {
  level(): number;
  take(): Uint8Array;
  setMuted(muted: boolean): void;
  close(): void;
};

const recorder = `
registerProcessor("chef-recorder", class extends AudioWorkletProcessor {
  process([input]) {
    const channel = input[0];
    if (channel) this.port.postMessage(channel.slice());
    return true;
  }
});
`;

function problemOf(cause: unknown): MicrophoneError {
  const name = cause instanceof DOMException ? cause.name : "";

  if (name === "NotAllowedError" || name === "SecurityError")
    return new MicrophoneError(
      "Chef can't use the microphone. Allow it in your system's privacy settings, then try again.",
    );

  if (name === "NotFoundError")
    return new MicrophoneError("No microphone found. Connect one and try again.");

  return new MicrophoneError("The microphone couldn't start. Close other apps that use it.");
}

export const captureMicrophone = (): Promise<MediaStream> =>
  navigator.mediaDevices
    .getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    .catch((cause: unknown) => Promise.reject(problemOf(cause)));

export async function openMicrophone(): Promise<Microphone> {
  const stream = await captureMicrophone();

  const context = new AudioContext({ sampleRate: speechSampleRate });
  const module = URL.createObjectURL(new Blob([recorder], { type: "text/javascript" }));
  const release = () => {
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  };

  try {
    await context.audioWorklet.addModule(module);

    const source = new MediaStreamAudioSourceNode(context, { mediaStream: stream });
    const worklet = new AudioWorkletNode(context, "chef-recorder", {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: "explicit",
    });

    let recorded: Float32Array[] = [];

    worklet.port.onmessage = ({ data }: MessageEvent<Float32Array>) => recorded.push(data);
    source.connect(worklet);

    return {
      level: loudnessOf(source),
      take: () => {
        const taken = recorded;

        recorded = [];

        return pcmOf(taken);
      },
      setMuted: (muted) => {
        for (const track of stream.getAudioTracks()) track.enabled = !muted;
      },
      close: release,
    };
  } catch (cause) {
    release();

    throw problemOf(cause);
  } finally {
    URL.revokeObjectURL(module);
  }
}

function pcmOf(blocks: ReadonlyArray<Float32Array>): Uint8Array {
  const length = blocks.reduce((sum, block) => sum + block.length, 0);
  const view = new DataView(new ArrayBuffer(length * 2));
  let offset = 0;

  for (const block of blocks)
    for (const sample of block) {
      view.setInt16(offset, Math.round(Math.max(-1, Math.min(1, sample)) * 32_767), true);
      offset += 2;
    }

  return new Uint8Array(view.buffer);
}
