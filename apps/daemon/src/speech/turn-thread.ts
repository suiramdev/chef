import { readFile } from "node:fs/promises";
import { parentPort, workerData } from "node:worker_threads";

import { Effect, Schema } from "effect";
import * as onnx from "onnxruntime-web/wasm";

import { TurnThreadData, TurnThreadRequest, type TurnThreadReply } from "./turn-messages";
import { whisperFeatures, whisperShape } from "./whisper-features";

const { model, runtime } = Schema.decodeUnknownSync(TurnThreadData)(workerData);

async function open() {
  onnx.env.wasm.numThreads = 1;
  onnx.env.wasm.wasmBinary = new Uint8Array(await readFile(runtime)).buffer;

  return onnx.InferenceSession.create(await readFile(model));
}

const opened = open();

async function finishedChance(speech: Float32Array): Promise<number> {
  const session = await opened;
  const input = new onnx.Tensor("float32", whisperFeatures(speech), [...whisperShape]);
  const { logits } = await session.run({ input_features: input });

  return Number(logits?.data[0] ?? 0);
}

parentPort?.on("message", (message) => {
  const { id, speech } = Schema.decodeUnknownSync(TurnThreadRequest)(message);

  void Effect.runPromise(
    Effect.tryPromise(() => finishedChance(speech)).pipe(
      Effect.tapError((cause) => Effect.logWarning("Turn detection failed", cause)),
      Effect.match({
        onFailure: (): TurnThreadReply => ({ id, chance: null }),
        onSuccess: (chance): TurnThreadReply => ({ id, chance }),
      }),
    ),
  ).then((reply) => parentPort?.postMessage(reply));
});
