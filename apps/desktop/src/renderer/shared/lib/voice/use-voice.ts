import type { SpokenMessage } from "@chef/domain";
import type { Heard } from "@chef/protocol";
import type { ComposerDictation } from "@chef/ui/components/composer-editor";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../api";
import { fromBase64 } from "../base64";
import { startListening, type Listening } from "./listening";
import { connectLive, type LiveConnection } from "./live-connection";
import { LiveTalk, type AgentProgress } from "./live-talk";
import { MicrophoneError, openMicrophone, type Microphone } from "./microphone";
import { Speaker } from "./speaker";
import { Talk, type Reply } from "./talk";

export type VoiceConversation = {
  readonly name: string;
  readonly working: boolean;
  readonly needsApproval: boolean;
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

type Talking = {
  update(progress: AgentProgress): void;
  close(): void;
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
  const talk = useRef<Talking | null>(null);
  const live = useRef<LiveConnection | null>(null);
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
    live.current?.close();
    live.current = null;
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

  const say = useCallback(async (said: string, spoken: SpokenMessage) => {
    const own = attempt.current;

    setSending(true);

    try {
      await latest.current.conversation?.say(said, spoken);

      return true;
    } catch (cause) {
      latest.current.startDictation().finish(said);
      latest.current.onProblem(userMessage(cause));

      return false;
    } finally {
      if (own === attempt.current) setSending(false);
    }
  }, []);

  const call = useCallback(
    (conversation: VoiceConversation) => {
      const own = attempt.current;
      const callId = crypto.randomUUID();
      const hangUp = () => void desktop.endLiveCall(callId).catch(() => undefined);

      const talking = new LiveTalk({
        name: conversation.name,
        alreadySaid: conversation.replies,
        speak: (text) =>
          void desktop.sayInLiveCall(callId, text).catch((cause: unknown) => {
            if (own === attempt.current) fail(cause);
          }),
        ask: (request) =>
          void say(request, { heard: null }).then((sent) => {
            if (!sent && own === attempt.current) talking.failed();
          }),
        onChange: (state) => {
          setHearing(state.hearing !== null);
          setText(state.hearing ?? "");
          setSpeaking(state.speaking);
        },
      });

      const connection = connectLive({
        answer: (offer) => desktop.startLiveCall(callId, offer, conversation.name),
        onConnected: () => setPreparing(false),
        onEvent: (event) => talking.receive(event),
        onProblem: fail,
      });

      live.current = {
        ...connection,
        close: () => {
          connection.close();
          hangUp();
        },
      };

      talk.current = talking;
      setMode("conversation");
      setPreparing(true);
    },
    [fail, say],
  );

  const converseByTurns = useCallback(async () => {
    const opened = await open().catch(fail);

    if (!opened || !latest.current.conversation) return;
    const listeningId = crypto.randomUUID();
    const own = attempt.current;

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
    talk.current = {
      update: ({ replies }) => talking.replies(replies),
      close: () => talking.close(),
    };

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
  }, [open, fail, say]);

  const converse = useCallback(async () => {
    claim();

    const own = attempt.current;
    const status = await desktop.speechStatus().catch(fail);

    if (!status || own !== attempt.current) return;
    if (!latest.current.conversation) return;
    if (status.settings.conversation === "live") return call(latest.current.conversation);

    return converseByTurns();
  }, [claim, call, converseByTurns, fail]);

  const replies = conversation?.replies;
  const agentWorking = conversation?.working === true;
  const needsApproval = conversation?.needsApproval === true;

  useEffect(() => {
    if (mode !== "conversation" || preparing || !replies) return;
    talk.current?.update({ replies, working: agentWorking, needsApproval });
  }, [mode, preparing, replies, agentWorking, needsApproval]);

  const working = sending || fetching || agentWorking;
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
    () =>
      (speaking
        ? (speaker.current?.level() ?? live.current?.agentLevel())
        : (microphone.current?.level() ?? live.current?.userLevel())) ?? 0,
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
      live.current?.setMuted(!muted);
      setMuted(!muted);
    },
    end,
  };
}
