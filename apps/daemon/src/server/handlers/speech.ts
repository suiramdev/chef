import { Effect } from "effect";

import { attempt } from "../../shared/errors";
import { commandsOf, sent, type CommandOf, type Handler } from "../exchange";

const types = [
  "speech-status",
  "set-speech-settings",
  "download-speech-model",
  "cancel-speech-download",
  "remove-speech-model",
  "search-speech-models",
  "add-speech-model",
  "speech-server-models",
  "prepare-speech",
  "listen",
  "stop-listening",
  "speak",
  "start-live-call",
  "say-in-live-call",
  "end-live-call",
] as const;

export const isSpeechCommand = commandsOf(types);

export const speechCommand: Handler<CommandOf<(typeof types)[number]>> = (
  { speech },
  { id, send },
  command,
) =>
  Effect.gen(function* () {
    if (command.type === "listen") {
      const heard = yield* attempt(() =>
        speech.listen(command.listeningId, Buffer.from(command.audio, "base64"), command.finish),
      );

      send({ id, type: "heard", heard });

      return sent;
    }

    if (command.type === "stop-listening") {
      speech.stopListening(command.listeningId);
      send({ id, type: "ack" });

      return sent;
    }

    if (command.type === "prepare-speech") {
      yield* attempt(() => speech.prepare(command.speaking));
      send({ id, type: "ack" });

      return sent;
    }

    if (command.type === "speech-server-models") {
      const models = yield* attempt(() => speech.serverModels());
      send({ id, type: "speech-server-models", models });

      return sent;
    }

    if (command.type === "search-speech-models") {
      const models = yield* attempt(() => speech.searchModels(command.kind, command.query));
      send({ id, type: "speech-models-found", models });

      return sent;
    }

    if (command.type === "speak") {
      const audio = yield* attempt(() => speech.speak(command.text));
      send({ id, type: "spoken", audio: audio.toString("base64") });

      return sent;
    }

    if (command.type === "start-live-call") {
      const answer = yield* attempt(() =>
        speech.calls.start(command.callId, command.offer, command.name),
      );

      send({ id, type: "live-call-started", answer });

      return sent;
    }

    if (command.type === "say-in-live-call" || command.type === "end-live-call") {
      if (command.type === "say-in-live-call")
        yield* attempt(() => speech.calls.say(command.callId, command.text));
      else speech.calls.end(command.callId);

      send({ id, type: "ack" });

      return sent;
    }

    if (command.type === "set-speech-settings")
      yield* attempt(() => speech.setSettings(command.settings, command.apiKey));
    else if (command.type === "download-speech-model")
      yield* attempt(() => speech.download(command.model));
    else if (command.type === "add-speech-model")
      yield* attempt(() => speech.addModel(command.kind, command.model));
    else if (command.type === "cancel-speech-download") speech.cancelDownload(command.model);
    else if (command.type === "remove-speech-model")
      yield* attempt(() => speech.removeModel(command.model));

    const status = yield* attempt(() => speech.status());
    send({ id, type: "speech-status", status });

    return sent;
  });
