import type { SpokenMessage } from "@chef/domain";
import type { Heard } from "@chef/protocol";
import type { ComposerDictation } from "@chef/ui/components/composer-editor";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../api";
import { fromBase64 } from "../base64";
import { startListening, type Listening } from "./listening";
import { MicrophoneError, openMicrophone, type Microphone } from "./microphone";
import { Speaker } from "./speaker";
import { Talk, type Reply } from "./talk";

export type VoiceConversation = {
  readonly name: string;
  readonly working: boolean;
  readonly activity: string | null;
  readonly replies: ReadonlyArray<Reply>;
  say(text: string, spoken: SpokenMessage): Promise<void>;
};

export type VoiceState =
  | "idle"
  | "preparing"
  | "dictating"
  | "finishing"
  | "listening"
  | "hearing"
  | "working"
  | "speaking";

export type Voice = {
  readonly state: VoiceState;
  readonly text: string;
  readonly muted: boolean;
  readonly preparing: boolean;
  level(): number;
  dictate(): void;
  finishDictation(): Promise<void>;
  converse(): void;
  toggleMute(): void;
  end(): void;
};

type Mode = "idle" | "dictating" | "finishing" | "conversation";

let endOther: (() => void) | null = null;

function splitChanging(text: string): [string, string] {
  const cut = text.lastIndexOf(" ");

  return cut < 0 ? ["", text] : [text.slice(0, cut), text.slice(cut + 1)];
}

const joined = (...parts: ReadonlyArray<string>) => parts.filter(Boolean).join(" ");

export function useVoice({
  conversation,
  startDictation,
  onSetup,
  onProblem,
}: {
  conversation: VoiceConversation | null;
  startDictation(): ComposerDictation;
  onSetup(): void;
  onProblem(message: string): void;
}): Voice {
  const [mode, setMode] = useState<Mode>("idle");
  const [text, setText] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [sending, setSending] = useState(false);
  const [muted, setMuted] = useState(false);
  const attempt = useRef(0);
  const listening = useRef<Listening | null>(null);
  const microphone = useRef<Microphone | null>(null);
  const talk = useRef<Talk | null>(null);
  const speaker = useRef<Speaker | null>(null);
  const stopDictation = useRef<(() => Promise<void>) | null>(null);
  const latest = useRef({ conversation, startDictation, onSetup, onProblem });

  useLayoutEffect(() => {
    latest.current = { conversation, startDictation, onSetup, onProblem };
  });

  const end = useCallback(() => {
    attempt.current += 1;
    listening.current?.close();
    listening.current = null;
    microphone.current = null;
    talk.current?.close();
    talk.current = null;
    speaker.current = null;
    stopDictation.current = null;
    setPreparing(false);
    setMode("idle");
    setText("");
    setHearing(false);
    setSpeaking(false);
    setFetching(false);
    setSending(false);
    setMuted(false);
  }, []);

  useEffect(
    () => () => {
      if (endOther === end) endOther = null;
      end();
    },
    [end],
  );

  const fail = useCallback(
    (cause: unknown) => {
      end();
      latest.current.onProblem(
        cause instanceof MicrophoneError ? cause.message : userMessage(cause),
      );
    },
    [end],
  );

  const claim = useCallback(() => {
    if (endOther !== end) endOther?.();
    endOther = end;
    attempt.current += 1;
  }, [end]);

  const open = useCallback(async (): Promise<Microphone | null> => {
    claim();

    const own = attempt.current;
    const { ready } = await desktop.speechStatus();

    if (own !== attempt.current) return null;

    if (!ready) {
      latest.current.onSetup();

      return null;
    }

    const opened = await openMicrophone();

    if (own !== attempt.current) {
      opened.close();

      return null;
    }

    microphone.current = opened;

    return opened;
  }, [claim]);

  const dictate = useCallback(async () => {
    const opened = await open().catch(fail);

    if (!opened) return;
    const listeningId = crypto.randomUUID();
    const dictation = latest.current.startDictation();
    let settled = "";
    let current = "";

    const take = (heard: Heard) => {
      if (heard.ended) settled = joined(settled, heard.text);
      current = heard.ended ? "" : heard.text;
      const [sure, changing] = splitChanging(current);

      dictation.write(joined(settled, sure), changing);
    };

    const keep = () => dictation.finish(joined(settled, current));

    const running = startListening({
      microphone: opened,
      hear: (audio, finish) => desktop.listen(listeningId, audio, finish),
      onHeard: take,
      onProblem: (cause) => {
        keep();
        fail(cause);
      },
    });

    listening.current = {
      finish: running.finish,
      close: () => {
        running.close();
        void desktop.stopListening(listeningId).catch(() => undefined);
      },
    };

    stopDictation.current = async () => {
      const own = attempt.current;

      stopDictation.current = null;
      setMode("finishing");

      try {
        const last = await running.finish();

        if (last) take(last);
        keep();
      } catch (cause) {
        keep();

        if (own === attempt.current) fail(cause);

        return;
      }

      await new Promise((resolve) => requestAnimationFrame(resolve));

      if (own === attempt.current) end();
    };

    setMode("dictating");
    setPreparing(true);

    const own = attempt.current;

    await desktop.prepareSpeech(false).catch(() => undefined);

    if (own === attempt.current) setPreparing(false);
  }, [open, fail, end]);

  const converse = useCallback(async () => {
    const opened = await open().catch(fail);

    if (!opened || !latest.current.conversation) return;
    const listeningId = crypto.randomUUID();
    const own = attempt.current;

    const say = async (said: string, spoken: SpokenMessage) => {
      setSending(true);

      try {
        await latest.current.conversation?.say(said, spoken);
      } catch (cause) {
        latest.current.startDictation().finish(said);
        latest.current.onProblem(userMessage(cause));
      } finally {
        if (own === attempt.current) setSending(false);
      }
    };

    const voice = new Speaker();

    const talking = new Talk({
      speaker: voice,
      alreadySaid: latest.current.conversation.replies,
      speak: (sentence) => desktop.speak(sentence).then(fromBase64),
      say: (said, spoken) => void say(said, spoken),
      onChange: (state) => {
        setHearing(state.hearing !== null);
        setText(state.hearing ?? "");
        setSpeaking(state.speaking);
        setFetching(state.fetching);
      },
      onProblem: (cause) => latest.current.onProblem(userMessage(cause)),
    });

    speaker.current = voice;
    talk.current = talking;

    const running = startListening({
      microphone: opened,
      hear: (audio, finish) => desktop.listen(listeningId, audio, finish),
      onProblem: fail,
      onHeard: (heard) => talking.hear(heard),
    });

    listening.current = {
      finish: running.finish,
      close: () => {
        running.close();
        void desktop.stopListening(listeningId).catch(() => undefined);
      },
    };

    setMode("conversation");
    setPreparing(true);
    await desktop.prepareSpeech(true).then(
      () => {
        if (own === attempt.current) setPreparing(false);
      },
      (cause: unknown) => {
        if (own === attempt.current) fail(cause);
      },
    );
  }, [open, fail]);

  const replies = conversation?.replies;

  useEffect(() => {
    if (mode !== "conversation" || preparing || !replies) return;
    talk.current?.replies(replies);
  }, [mode, preparing, replies]);

  const working = sending || fetching || conversation?.working === true;
  const state: VoiceState =
    mode !== "conversation"
      ? mode
      : preparing && !hearing
        ? "preparing"
        : hearing
          ? "hearing"
          : speaking
            ? "speaking"
            : working
              ? "working"
              : "listening";

  const level = useCallback(
    () => (speaking ? speaker.current?.level() : microphone.current?.level()) ?? 0,
    [speaking],
  );

  return {
    state,
    text,
    muted,
    preparing,
    level,
    dictate: () => void dictate(),
    finishDictation: async () => {
      await stopDictation.current?.();
    },
    converse: () => void converse(),
    toggleMute: () => {
      microphone.current?.setMuted(!muted);
      setMuted(!muted);
    },
    end,
  };
}
