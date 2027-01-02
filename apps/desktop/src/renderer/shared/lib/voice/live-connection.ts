import { Option, Schema } from "effect";

import { loudnessOf } from "./loudness";
import { CallError, captureMicrophone } from "./microphone";

const Turn = Schema.Struct({
  id: Schema.String,
  role: Schema.Literals(["user", "assistant"]),
  transcript: Schema.optional(Schema.String),
});

const LiveEvent = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ type: Schema.Literal("turn.created"), turn: Turn }),
    Schema.Struct({
      type: Schema.Literal("turn.delta"),
      turn_id: Schema.String,
      delta: Schema.String,
    }),
    Schema.Struct({ type: Schema.Literal("turn.done"), turn: Turn }),
    Schema.Struct({
      type: Schema.Literal("delegation.created"),
      item: Schema.Struct({
        id: Schema.String,
        content: Schema.Array(Schema.Struct({ text: Schema.optional(Schema.String) })),
      }),
    }),
  ]),
);

export type LiveEvent = typeof LiveEvent.Type;

const decodeEvent = Schema.decodeUnknownOption(LiveEvent);

const cutOff = "The call was cut off. Start it again to keep talking.";

export type LiveConnection = {
  userLevel(): number;
  agentLevel(): number;
  setMuted(muted: boolean): void;
  close(): void;
};

export function connectLive({
  answer,
  onConnected,
  onEvent,
  onProblem,
}: {
  answer(offer: string): Promise<string>;
  onConnected(): void;
  onEvent(event: LiveEvent): void;
  onProblem(cause: unknown): void;
}): LiveConnection {
  const context = new AudioContext();
  const peer = new RTCPeerConnection();
  const player = new Audio();
  let microphone: MediaStream | null = null;
  let userLevel = () => 0;
  let agentLevel = () => 0;
  let muted = false;
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;

    for (const track of microphone?.getTracks() ?? []) track.stop();
    player.srcObject = null;
    peer.close();
    void context.close();
  };

  const fail = (cause: unknown) => {
    if (closed) return;
    close();
    onProblem(cause);
  };

  const setMuted = (next: boolean) => {
    muted = next;

    for (const track of microphone?.getAudioTracks() ?? []) track.enabled = !muted;
  };

  const connect = async () => {
    const captured = await captureMicrophone();

    microphone = captured;

    if (closed) {
      for (const track of captured.getTracks()) track.stop();

      return;
    }

    setMuted(muted);
    userLevel = loudnessOf(new MediaStreamAudioSourceNode(context, { mediaStream: captured }));

    for (const track of captured.getAudioTracks()) peer.addTrack(track, captured);

    const offer = await peer.createOffer();

    await peer.setLocalDescription(offer);
    const sdp = await answer(offer.sdp ?? "");

    if (!closed) await peer.setRemoteDescription({ type: "answer", sdp });
  };

  peer.addEventListener("track", ({ streams, track }) => {
    const stream = streams[0] ?? new MediaStream([track]);

    player.srcObject = stream;
    player.play().catch(fail);
    agentLevel = loudnessOf(new MediaStreamAudioSourceNode(context, { mediaStream: stream }));
  });

  peer.addEventListener("connectionstatechange", () => {
    if (peer.connectionState === "failed") fail(new CallError(cutOff));
  });

  const events = peer.createDataChannel("oai-events");

  events.addEventListener("open", () => {
    if (!closed) onConnected();
  });

  events.addEventListener("close", () => fail(new CallError(cutOff)));
  events.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    const event = Option.getOrUndefined(decodeEvent(data));

    if (event && !closed) onEvent(event);
  });

  connect().catch(fail);

  return { userLevel: () => userLevel(), agentLevel: () => agentLevel(), setMuted, close };
}
