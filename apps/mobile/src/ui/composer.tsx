import type { MentionData } from "@chef/client-runtime/mentions";
import type { Mission } from "@chef/domain";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";

import type { Attachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { environments } from "../model/environments";
import {
  attachedId,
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
import { toastError } from "./toast";

const uuid = () => globalThis.crypto.randomUUID();

export function Composer({
  environment,
  projectId,
  mission,
  prompt,
  onPrompt,
  attachments,
  placeholder,
  model,
  onModel,
  context,
  working = false,
  onStop,
  stopping = false,
  onSend,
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
  readonly model: string;
  readonly onModel?: () => void;
  readonly context?: string | null;
  readonly working?: boolean;
  readonly onStop?: () => void;
  readonly stopping?: boolean;
  readonly onSend: () => void;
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

  const stopRephrasing = () => {
    const rephraseId = activeRephrase.current;

    if (!environment || !rephraseId) return;
    activeRephrase.current = null;
    setWave("idle");
    void environments
      .call(environment.key, { type: "cancel-rephrase", rephraseId }, "rephrase-cancelled")
      .catch(() => undefined);
  };

  const rephrase = async () => {
    if (!environment || !account || activeRephrase.current) return;

    if (attachments.uploading) {
      toastError("Wait for attachments to finish uploading before rephrasing.");

      return;
    }

    const rephraseId = uuid();
    const before = prompt;
    activeRephrase.current = rephraseId;
    setWave("working");
    AccessibilityInfo.announceForAccessibility("Rephrasing your prompt");

    try {
      const reply = await environments.call(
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
      );

      if (activeRephrase.current !== rephraseId) return;
      const after: Prompt = {
        text: reply.prompt,
        mentions: reply.mentions.flatMap(({ start, end, source }) => {
          const target = before.mentions[source]?.target;

          return target ? [{ start, end, target }] : [];
        }),
      };

      onPrompt(after);
      setRephrased({ before, after });
      setWave("landed");
      AccessibilityInfo.announceForAccessibility("Prompt rephrased");
    } catch (cause) {
      if (activeRephrase.current !== rephraseId) return;
      setWave("idle");
      toastError(messageOf(cause));
    } finally {
      if (activeRephrase.current === rephraseId) activeRephrase.current = null;
    }
  };

  const canSend = written && !disabled && !attachments.uploading && !rephrasing;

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
              onPrompt(undoable);
              setRephrased(null);
            }
          : undefined
      }
      onStop={onStop}
      onSend={onSend}
    >
      <ComposerEditor
        prompt={prompt}
        inserts={inserts}
        blurs={blurs}
        attachments={attachments.items}
        snapshot={environment?.snapshot ?? null}
        placeholder={placeholder}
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
