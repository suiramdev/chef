/// <reference types="bun-types" />

import { afterEach, expect, test } from "bun:test";
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { StoredSpeechSettings } from "@chef/database";
import { defaultSpeechSettings, type SpeechSettings } from "@chef/domain";
import { speechSampleRate } from "@chef/protocol";

import { speechCatalog, type CatalogModel, type ModelFiles } from "../src/speech/models";
import { Speech } from "../src/speech/speech";
import { pauseNeeded, soundsFinished, TurnListener } from "../src/speech/turn-listener";

const cleanups: Array<() => void | Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const worker = `
let turns = 0;
process.on("message", ({ id, task }) => {
  if (task.type === "speak")
    return process.send({ id, result: { audio: new Uint8Array([1, 0]), sampleRate: 44100 } });
  if (task.type === "try-model")
    return process.send(task.model.endsWith("broken") ? { id, problem: "no" } : { id, result: { voices: 3 } });
  if (task.type === "listen") {
    turns += 1;
    if (task.audio.length === 6) process.exit(1);
    return process.send({ id, result: { text: "heard " + turns, speaking: !task.finish, spokenMs: 0, noise: false, ended: task.finish } });
  }
  process.send({ id, result: null });
});
`;

async function openSpeech(
  settings: Partial<SpeechSettings>,
  catalog: ReadonlyArray<CatalogModel> = [],
  listeningAids: ReadonlyArray<ModelFiles> = [{ directory: "detector", source: "", files: [] }],
  huggingFace?: string,
) {
  const dataDirectory = await mkdtemp(path.join(tmpdir(), "chef-speech-"));
  const script = path.join(dataDirectory, "worker.cjs");
  let stored: StoredSpeechSettings = {
    settings: { ...defaultSpeechSettings, ...settings },
    sealedApiKey: null,
  };

  await writeFile(script, worker);

  const speech = new Speech({
    database: {
      speechSettings: async () => stored,
      setSpeechSettings: async (next) => {
        stored = next;
      },
    },
    secrets: {
      seal: async (value) => `sealed:${value}`,
      open: async (value) => value.slice("sealed:".length),
    },
    dataDirectory,
    catalog,
    listeningAids,
    worker: script,
    huggingFace,
  });

  cleanups.push(
    () => rm(dataDirectory, { recursive: true, force: true }),
    () => speech.close(),
  );

  return { speech, dataDirectory, stored: () => stored };
}

function tone(seconds: number, level: number): Buffer {
  const audio = Buffer.alloc(Math.round(seconds * speechSampleRate) * 2);

  for (let index = 0; index < audio.length / 2; index++)
    audio.writeInt16LE(Math.round(Math.sin(index / 6) * level * 32_767), index * 2);

  return audio;
}

async function settled(speech: Speech) {
  for (;;) {
    const { models } = await speech.status();

    if (models.every(({ state }) => state === "missing" || state === "ready")) return models;
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test("a speech server gets one recording per pause, with the saved key", async () => {
  const requests: Array<{ key: string | null; model: unknown; bytes: number }> = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      if (new URL(request.url).pathname === "/v1/audio/speech")
        return new Response(`spoken ${Object(await request.json()).input}`);

      const form = await request.formData();
      const file = form.get("file");

      requests.push({
        key: request.headers.get("authorization"),
        model: form.get("model"),
        bytes: file instanceof Blob ? file.size : 0,
      });

      return Response.json({ text: ` sentence ${requests.length} ` });
    },
  });

  cleanups.push(() => server.stop(true));
  const { speech, stored } = await openSpeech({});

  await speech.setSettings(
    {
      ...defaultSpeechSettings,
      engine: "server",
      server: {
        url: `http://127.0.0.1:${server.port}/v1/`,
        transcriptionModel: "whisper",
        speechModel: "voice",
        voice: "alloy",
      },
    },
    "secret",
  );

  expect(await speech.status()).toMatchObject({ ready: true, hasApiKey: true });

  const id = randomUUID();

  expect(await speech.listen(id, tone(1, 0), false)).toEqual({
    text: "",
    speaking: false,
    spokenMs: 0,
    noise: false,
    ended: false,
  });

  expect(await speech.listen(id, tone(1, 0.3), false)).toEqual({
    text: "",
    speaking: true,
    spokenMs: 1000,
    noise: false,
    ended: false,
  });

  expect(await speech.listen(id, tone(1.5, 0), false)).toEqual({
    text: "sentence 1",
    speaking: false,
    spokenMs: 0,
    noise: false,
    ended: true,
  });

  await speech.listen(id, tone(0.5, 0.3), false);

  expect(await speech.listen(id, Buffer.alloc(0), true)).toEqual({
    text: "sentence 2",
    speaking: false,
    spokenMs: 0,
    noise: false,
    ended: true,
  });

  expect(requests.map(({ key, model }) => [key, model])).toEqual([
    ["Bearer secret", "whisper"],
    ["Bearer secret", "whisper"],
  ]);

  expect(requests[0]!.bytes).toBeGreaterThan(speechSampleRate * 2);
  expect((await speech.speak("Hello")).toString()).toBe("spoken Hello");

  await speech.setSettings(
    {
      ...stored().settings,
      server: { ...stored().settings.server, url: "https://elsewhere.example/v1" },
    },
    undefined,
  );

  expect(stored().sealedApiKey).toBeNull();
});

test("voice models download once, and only when they match their checksum", async () => {
  const content = "model";
  const server = Bun.serve({ port: 0, fetch: () => new Response(content) });

  cleanups.push(() => server.stop(true));

  const model = (sha256: string): ReadonlyArray<CatalogModel> =>
    speechCatalog
      .filter(({ id }) => id === "parakeet-tdt-v3" || id === "supertonic-3")
      .map((item) => ({
        ...item,
        source: `http://127.0.0.1:${server.port}`,
        files: [{ name: "model.onnx", size: content.length, sha256 }],
      }));

  const checksum = createHash("sha256").update(content).digest("hex");
  const good = await openSpeech({ listeningModel: "parakeet-tdt-v3" }, model(checksum));

  await expect(good.speech.speak("Hello")).rejects.toThrow("Download the voice models");

  await good.speech.download("parakeet-tdt-v3");

  expect(await settled(good.speech)).toMatchObject([
    { id: "parakeet-tdt-v3", state: "ready", problem: null },
    { id: "supertonic-3", state: "missing" },
  ]);

  expect((await good.speech.status()).ready).toBe(false);

  await good.speech.download("supertonic-3");
  await settled(good.speech);

  expect((await good.speech.status()).ready).toBe(true);
  expect((await good.speech.speak("Hello")).subarray(0, 4).toString()).toBe("RIFF");

  await good.speech.removeModel("parakeet-tdt-v3");

  expect((await good.speech.status()).ready).toBe(false);

  const bad = await openSpeech({}, model("0".repeat(64)));

  await bad.speech.download("parakeet-tdt-v3");

  expect(await settled(bad.speech)).toMatchObject([
    { state: "missing", problem: expect.stringContaining("The download stopped") },
    { state: "missing", problem: null },
  ]);

  expect(
    existsSync(path.join(bad.dataDirectory, "speech-models/parakeet-tdt-0.6b-v3-int8/model.onnx")),
  ).toBe(false);
});

test("listening on this computer survives a crash of the speech process", async () => {
  const { speech, dataDirectory } = await openSpeech({ listeningModel: "parakeet-tdt-v3" }, [
    ...speechCatalog,
  ]);

  const id = randomUUID();

  for (const directory of ["detector", ...speechCatalog.map((model) => model.directory)]) {
    await mkdir(path.join(dataDirectory, "speech-models", directory), { recursive: true });
    await writeFile(path.join(dataDirectory, "speech-models", directory, "complete"), "");
  }

  expect(await speech.listen(id, Buffer.alloc(2), false)).toEqual({
    text: "heard 1",
    speaking: true,
    spokenMs: 0,
    noise: false,
    ended: false,
  });

  await expect(speech.listen(id, Buffer.alloc(6), false)).rejects.toThrow("Voice couldn't run");
  expect(await speech.listen(id, Buffer.alloc(2), true)).toEqual({
    text: "heard 1",
    speaking: false,
    spokenMs: 0,
    noise: false,
    ended: true,
  });
});

test("TinyASR needs only the files of the languages you speak", async () => {
  const tiny = speechCatalog.filter(({ id }) => id === "tinyasr");
  const { speech, stored } = await openSpeech({}, tiny);

  const sizeFor = async (settings: Partial<SpeechSettings>) => {
    await speech.setSettings({ ...stored().settings, ...settings }, undefined);

    return (await speech.status()).models[0]!.size;
  };

  const english = await sizeFor({ spokenLanguages: ["en"] });

  expect(await sizeFor({ spokenLanguages: ["en", "uk"] })).toBe(english);
  expect(await sizeFor({ spokenLanguages: ["en", "fr"] })).toBeGreaterThan(english);
  expect(await sizeFor({ language: "en" })).toBe(english);
});

function huggingFace(names: ReadonlyArray<string>) {
  const content = "weights";
  const files = (name: string) =>
    name.endsWith("plain")
      ? ["model.safetensors"]
      : ["config.json", "../escape.json", "onnx/model.onnx", "onnx/model_quantized.onnx"];

  const described = (name: string) => ({
    id: name,
    sha: "abc",
    downloads: 5,
    gated: name.endsWith("gated") ? "manual" : false,
    config: { model_type: "vits" },
    cardData: { license: "mit", language: ["en", "klingon"] },
    siblings: files(name).map((rfilename) => ({
      rfilename,
      size: content.length,
      blobId: createHash("sha1").update(`blob ${content.length}\0${content}`).digest("hex"),
      lfs: rfilename.endsWith(".onnx")
        ? { sha256: createHash("sha256").update(content).digest("hex") }
        : undefined,
    })),
  });

  const requested: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      const { pathname, searchParams } = new URL(request.url);

      if (pathname === "/api/models")
        return Response.json(searchParams.has("author") ? [] : names.map(described));

      if (pathname.startsWith("/api/models/")) {
        const name = pathname.slice("/api/models/".length);

        return names.includes(name)
          ? Response.json(described(name))
          : new Response("", { status: 401 });
      }

      requested.push(pathname);

      return new Response(content);
    },
  });

  cleanups.push(() => server.stop(true));

  return { address: `http://127.0.0.1:${server.port}`, requested };
}

test("a search lists the models that run, and says why the one you asked for doesn't", async () => {
  const { address } = huggingFace(["some/voice", "some/plain", "some/gated"]);
  const { speech } = await openSpeech({}, [], [], address);

  expect(await speech.searchModels("speaking", "voice")).toEqual([
    {
      id: "hf:some/voice",
      size: 14,
      downloads: 5,
      license: "mit",
      languages: ["en"],
      problem: null,
    },
  ]);

  expect(
    await speech.searchModels("speaking", "https://huggingface.co/some/plain/tree/main"),
  ).toMatchObject([
    { id: "hf:some/plain", problem: expect.stringContaining("can't run this format") },
    { id: "hf:some/voice", problem: null },
  ]);

  await expect(speech.addModel("speaking", "hf:some/gated")).rejects.toThrow("request access");
  await expect(speech.addModel("speaking", "hf:some/missing")).rejects.toThrow("isn't on");
});

test("a model from Hugging Face is tried before it can be used, and can be removed", async () => {
  const { address, requested } = huggingFace(["some/voice", "some/broken"]);
  const { speech, stored } = await openSpeech({}, [], [], address);

  await speech.addModel("speaking", "hf:some/voice");

  expect(await settled(speech)).toMatchObject([
    { id: "hf:some/voice", added: true, state: "ready", voices: 3 },
  ]);

  expect(requested.toSorted()).toEqual([
    "/some/voice/resolve/abc/config.json",
    "/some/voice/resolve/abc/onnx/model_quantized.onnx",
  ]);

  await speech.setSettings({ ...stored().settings, speakingModel: "hf:some/voice" }, undefined);
  await speech.removeModel("hf:some/voice");

  expect(stored().settings.speakingModel).toBe(defaultSpeechSettings.speakingModel);
  expect((await speech.status()).models).toEqual([]);

  await speech.addModel("speaking", "hf:some/broken");

  expect(await settled(speech)).toMatchObject([
    { id: "hf:some/broken", state: "missing", problem: expect.stringContaining("can't run") },
  ]);
});

const voice = (seconds: number) => new Float32Array(seconds * speechSampleRate).fill(0.5);
const silence = (seconds: number) => new Float32Array(seconds * speechSampleRate);

function listenerHearing(texts: ReadonlyArray<string>, voiceChance = 1) {
  const left = [...texts];

  return new TurnListener({
    voiced: (samples) => samples[0] !== 0,
    voiceChance: () => voiceChance,
    finishedChance: async () => null,
    transcript: () => ({ read: async () => left.shift() ?? "" }),
    live: false,
  });
}

test("a finished sentence ends the turn sooner than an unfinished one", async () => {
  const finished = listenerHearing(["Check it on Windows."]);

  await finished.hear(voice(1), false);
  await finished.hear(silence(0.4), false);

  expect(await finished.hear(silence(0.3), false)).toMatchObject({
    text: "Check it on Windows.",
    ended: true,
  });

  const open = listenerHearing(["Check it on Windows and", "Check it on Windows and Linux."]);

  await open.hear(voice(1), false);
  await open.hear(silence(0.4), false);

  expect(await open.hear(silence(0.3), false)).toMatchObject({ speaking: true, ended: false });

  await open.hear(voice(1), false);
  await open.hear(silence(0.4), false);

  expect(await open.hear(silence(0.3), false)).toMatchObject({
    text: "Check it on Windows and Linux.",
    ended: true,
  });
});

test("a noise without words never becomes a message", async () => {
  const listener = listenerHearing([""]);

  expect(await listener.hear(voice(0.3), false)).toMatchObject({ speaking: true });

  await listener.hear(silence(0.4), false);

  expect(await listener.hear(silence(0.4), false)).toMatchObject({ speaking: false, ended: false });
});

test("a sentence that trails off isn't finished", () => {
  expect(["Fix the test.", "Vraiment ?", "请修复它。"].map(soundsFinished)).toEqual([
    true,
    true,
    true,
  ]);

  expect(["Fix the.", "Well...", "Fix the test"].map(soundsFinished)).toEqual([
    false,
    false,
    false,
  ]);
});

test("a voice that sounds finished ends the turn sooner, one that doesn't gets more time", () => {
  const pauses = [0.9, null, 0.1].map((chance) => pauseNeeded("Check it on Windows.", chance));

  expect(pauses).toEqual(pauses.toSorted((left, right) => left - right));
  expect(new Set(pauses).size).toBe(3);
  expect(pauseNeeded("Check it on", 0.9)).toBeGreaterThan(pauseNeeded("Check it.", 0.1));

  expect(pauseNeeded("The thing is that", 0.9)).toBeGreaterThan(1500);
});

test("a sound that isn't a voice is reported as noise", async () => {
  const listener = listenerHearing(["Yeah."], 0.01);

  await listener.hear(voice(0.3), false);

  expect(await listener.hear(voice(0.1), false)).toMatchObject({ noise: true });
});
