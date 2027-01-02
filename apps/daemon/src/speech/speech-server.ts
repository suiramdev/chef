import type { SpeechSettings } from "@chef/domain";
import { speechSampleRate } from "@chef/protocol";
import { Schema } from "effect";

import { wavOf } from "./audio";
import { SpeechError } from "./errors";

const timeoutMs = 60_000;
const ModelList = Schema.Struct({ data: Schema.Array(Schema.Struct({ id: Schema.String })) });
const Transcription = Schema.Struct({ text: Schema.String });

export type SpeechServer = {
  readonly server: SpeechSettings["server"];
  readonly language: SpeechSettings["language"];
  readonly apiKey: string | null;
};

async function request(
  { server, apiKey }: SpeechServer,
  endpoint: string,
  body?: FormData | string,
): Promise<Response> {
  const headers = new Headers(apiKey ? { authorization: `Bearer ${apiKey}` } : undefined);

  if (body !== undefined && !(body instanceof FormData))
    headers.set("content-type", "application/json");

  const response = await fetch(`${server.url.replace(/\/+$/, "")}/${endpoint}`, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  }).catch(() => {
    throw new SpeechError(
      "The speech server didn't answer. Check its address in Settings › Voice.",
    );
  });

  if (response.status === 401 || response.status === 403)
    throw new SpeechError("The speech server refused the API key. Check it in Settings › Voice.");

  if (!response.ok)
    throw new SpeechError(
      `The speech server answered with an error (${response.status}). Check its models in Settings › Voice.`,
    );

  return response;
}

export async function transcribe(target: SpeechServer, audio: Buffer): Promise<string> {
  const form = new FormData();

  form.set(
    "file",
    new Blob([Uint8Array.from(wavOf(audio, speechSampleRate))], { type: "audio/wav" }),
    "speech.wav",
  );

  form.set("model", target.server.transcriptionModel);
  form.set("response_format", "json");

  if (target.language) form.set("language", target.language);

  const response = await request(target, "audio/transcriptions", form);
  const transcription = await response
    .json()
    .then(Schema.decodeUnknownPromise(Transcription), () => {
      throw new SpeechError("The speech server didn't return a transcription.");
    });

  return transcription.text.trim();
}

export async function synthesize(target: SpeechServer, text: string): Promise<Buffer> {
  const response = await request(
    target,
    "audio/speech",
    JSON.stringify({
      model: target.server.speechModel,
      voice: target.server.voice,
      input: text,
      response_format: "wav",
    }),
  );

  return Buffer.from(await response.arrayBuffer());
}

export async function serverModels(target: SpeechServer): Promise<ReadonlyArray<string>> {
  const response = await request(target, "models");
  const list = await response.json().then(Schema.decodeUnknownPromise(ModelList), () => {
    throw new SpeechError("The speech server didn't return a list of models.");
  });

  return list.data.map(({ id }) => id).toSorted((a, b) => a.localeCompare(b));
}
