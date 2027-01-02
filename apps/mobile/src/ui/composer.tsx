import type { MentionData } from "@chef/client-runtime/mentions";
import type { Mission } from "@chef/domain";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";

import type { Attachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { environments } from "../model/environments";
import {
  attachedId,
  emptyPrompt,
  fileMention,
  type MentionQuery,
  type Prompt,
  withFilesOnly,
} from "../model/prompt";
import { messageOf } from "../model/remote";
import { allows } from "../model/use-environments";
import { ComposerEditor } from "./composer-editor";
import { AttachSheetView, ComposerView } from "./composer-view";
import { MentionPicker } from "./mention-picker";
import { toast, toastError } from "./toast";

const uuid = () => globalThis.crypto.randomUUID();

export function Composer({
  environment,
  projectId,
  mission,
  prompt,
  onPrompt,
  attachments,
  placeholder,
  suggestion = null,
  model,
  onModel,
  context,
  working = false,
  onStop,
  stopping = false,
  onSend,
  onSendAway,
  sending = false,
  disabled = false,
  tall = false,
  autoFocus = false,
  sendLabel = "Send message",
}: {
  readonly environment: EnvironmentView | null;
  readonly projectId: string | null;
  readonly mission: Mission | null;
  readonly prompt: Prompt;
  readonly onPrompt: (prompt: Prompt) => void;
  readonly attachments: Attachments;
  readonly placeholder: string;
  readonly suggestion?: string | null;
  readonly model: string;
  readonly onModel?: () => void;
  readonly context?: string | null;
  readonly working?: boolean;
  readonly onStop?: () => void;
  readonly stopping?: boolean;
  readonly onSend: () => void;
  readonly onSendAway: (prompt: Prompt, original: Prompt) => Promise<void>;
  readonly sending?: boolean;
  readonly disabled?: boolean;
  readonly tall?: boolean;
  readonly autoFocus?: boolean;
  readonly sendLabel?: string;
}) {
  const [query, setQuery] = useState<MentionQuery | null>(null);
  const [inserts, setInserts] = useState<ReadonlyArray<MentionData>>([]);
  const [blurs, setBlurs] = useState(0);
  const [editorHeight, setEditorHeight] = useState(48);
  const [adding, setAdding] = useState(false);
  const [focused, setFocused] = useState(autoFocus);
  const [wave, setWave] = useState<"idle" | "working" | "landed">("idle");
  const [rephrased, setRephrased] = useState<{ before: Prompt; after: Prompt } | null>(null);
  const picker = useRef<(() => Promise<void>) | null>(null);
  const activeRephrase = useRef<string | null>(null);
  const settledText = useRef<string | null>(null);
  const sendsRephrased = useRef(false);
  const continueAway = useRef<(() => void) | null>(null);
  const [sendRephrased, setSendRephrased] = useState(false);
  const rephrasing = wave === "working";
  const written = prompt.text.trim() !== "";
  const open = tall || focused || prompt.text !== "" || attachments.items.length > 0;
  const undoable = rephrased?.after === prompt ? rephrased.before : null;
  const account = environment?.snapshot?.agentAccounts[0];
  const canRephrase =
    written &&
    account !== undefined &&
    environment?.snapshot?.rephraseSettings.enabled === true &&
    allows(environment, "operate");

  const automatic = canRephrase && environment.snapshot?.rephraseSettings.automatic === true;
  const suggested = prompt.text === "" && !disabled && !sending ? suggestion : null;

  useEffect(() => {
    if (suggested) AccessibilityInfo.announceForAccessibility(`Suggested message: ${suggested}`);
  }, [suggested]);

  const insert = (mention: MentionData) => setInserts((current) => [...current, mention]);

  const release = (then: () => void) => {
    setBlurs((count) => count + 1);
    then();
  };

  const files = useRef(new Map<string, "attached" | "mentioned">());

  useEffect(() => {
    const localIds = attachments.items.map(({ localId }) => localId);

    for (const item of attachments.items) {
      if (files.current.has(item.localId)) continue;
      files.current.set(item.localId, "attached");
      insert(fileMention(item));
    }

    const kept = withFilesOnly(prompt, localIds);

    if (kept !== prompt) onPrompt(kept);
    const mentioned = new Set(kept.mentions.map(({ target }) => attachedId(target)));

    for (const localId of localIds)
      if (mentioned.has(localId)) files.current.set(localId, "mentioned");
      else if (files.current.get(localId) === "mentioned") attachments.remove(localId);
  }, [attachments, onPrompt, prompt]);

  useEffect(() => {
    if (wave !== "landed") return;
    const timer = setTimeout(() => setWave("idle"), 1000);

    return () => clearTimeout(timer);
  }, [wave]);

  useEffect(
    () => () => {
      if (!activeRephrase.current || !sendsRephrased.current) return;
      activeRephrase.current = null;
      continueAway.current?.();
    },
    [],
  );

  const stopRephrasing = () => {
    const rephraseId = activeRephrase.current;

    if (!environment || !rephraseId) return;
    activeRephrase.current = null;
    settledText.current = prompt.text;
    setWave("idle");
    void environments
      .call(environment.key, { type: "cancel-rephrase", rephraseId }, "rephrase-cancelled")
      .catch(() => undefined);
  };

  const rephrase = async (send = false) => {
    if (!environment || !account || activeRephrase.current) return;

    if (attachments.uploading) {
      toastError("Wait for attachments to finish uploading before rephrasing.");

      return;
    }

    const rephraseId = uuid();
    const before = prompt;
    activeRephrase.current = rephraseId;
    sendsRephrased.current = send;
    setWave("working");
    AccessibilityInfo.announceForAccessibility("Rephrasing your prompt");

    const rewriting = environments
      .call(
        environment.key,
        {
          type: "rephrase-prompt",
          rephraseId,
          agentAccountId: account.id,
          prompt: before.text,
          context: attachments.contextOf(before.mentions),
        },
        "prompt-rephrased",
        90_000,
      )
      .then((reply): Prompt => ({
        text: reply.prompt,
        mentions: reply.mentions.flatMap(({ start, end, source }) => {
          const target = before.mentions[source]?.target;

          return target ? [{ start, end, target }] : [];
        }),
      }));

    continueAway.current = () => {
      onPrompt(emptyPrompt);
      toast("Rephrasing your message, then sending it");

      void rewriting.catch(() => before).then((written) => onSendAway(written, before));
    };

    try {
      const after = await rewriting;

      if (activeRephrase.current !== rephraseId) return;

      onPrompt(after);
      settledText.current = after.text;
      setRephrased({ before, after });
      setWave("landed");
      setSendRephrased(send);
      AccessibilityInfo.announceForAccessibility("Prompt rephrased");
    } catch (cause) {
      if (activeRephrase.current !== rephraseId) return;
      settledText.current = before.text;
      setWave("idle");
      toastError(
        send
          ? `${messageOf(cause)} Or send your message again to send it as you wrote it.`
          : messageOf(cause),
      );
    } finally {
      if (activeRephrase.current === rephraseId) activeRephrase.current = null;
    }
  };

  const canSend = written && !disabled && !attachments.uploading && !rephrasing;

  const send = () => {
    if (automatic && prompt.text !== settledText.current) void rephrase(true);
    else onSend();
  };

  const sendNow = useEffectEvent(() => {
    if (canSend) onSend();
  });

  useEffect(() => {
    if (!sendRephrased) return;
    setSendRephrased(false);
    sendNow();
  }, [sendRephrased]);

  return (
    <ComposerView
      open={open}
      tall={tall}
      editorHeight={editorHeight}
      written={written}
      model={model}
      context={context}
      rephrase={rephrasing ? "working" : canRephrase ? "ready" : "hidden"}
      disabled={disabled}
      working={working}
      stopping={stopping}
      sending={sending}
      canSend={canSend}
      sendLabel={sendLabel}
      picker={
        query && environment && !rephrasing ? (
          <MentionPicker
            environment={environment}
            projectId={projectId}
            mission={mission}
            query={query}
            onPick={insert}
          />
        ) : null
      }
      sheet={
        <AttachSheetView
          open={adding}
          onClose={() => setAdding(false)}
          onClosed={() => {
            void picker.current?.();
            picker.current = null;
          }}
          onPhotos={() => {
            picker.current = attachments.pickPhotos;
            setAdding(false);
          }}
          onFiles={() => {
            picker.current = attachments.pickFiles;
            setAdding(false);
          }}
        />
      }
      onAttach={() => release(() => setAdding(true))}
      onRephrase={() => (rephrasing ? stopRephrasing() : void rephrase())}
      onModel={onModel && (() => release(onModel))}
      onUndo={
        undoable
          ? () => {
              settledText.current = undoable.text;
              onPrompt(undoable);
              setRephrased(null);
            }
          : undefined
      }
      onStop={onStop}
      onSend={send}
    >
      <ComposerEditor
        prompt={prompt}
        inserts={inserts}
        blurs={blurs}
        attachments={attachments.items}
        snapshot={environment?.snapshot ?? null}
        placeholder={placeholder}
        suggestion={suggested}
        open={open}
        disabled={disabled}
        autoFocus={autoFocus}
        wave={wave}
        onPrompt={onPrompt}
        onQuery={setQuery}
        onFocused={setFocused}
        onHeight={setEditorHeight}
      />
    </ComposerView>
  );
}
