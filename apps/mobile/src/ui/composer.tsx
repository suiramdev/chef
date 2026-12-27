import type { MentionData } from "@chef/client-runtime/mentions";
import type { Mission } from "@chef/domain";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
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
import { Button, IconButton } from "./controls";
import { Icon } from "./icon";
import { Group, Row } from "./list";
import { MentionPicker } from "./mention-picker";
import { Sheet } from "./sheet";
import { Txt } from "./text";
import { toastError } from "./toast";

const toolsHeight = 46;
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
  const styles = useStyles();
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
    <View>
      {query && environment && !rephrasing ? (
        <MentionPicker
          environment={environment}
          projectId={projectId}
          mission={mission}
          query={query}
          onPick={insert}
        />
      ) : null}
      <View
        style={[
          styles.box,
          {
            height: open ? Math.max(editorHeight, tall ? 120 : 0) + toolsHeight : editorHeight + 2,
          },
        ]}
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
        <View style={styles.tools}>
          <IconButton
            icon="attach"
            label="Attach files"
            disabled={disabled || rephrasing}
            onPress={() => release(() => setAdding(true))}
          />
          {canRephrase || rephrasing ? (
            <IconButton
              icon={rephrasing ? "stop" : "enhance"}
              label={rephrasing ? "Stop rephrasing" : "Rephrase prompt"}
              disabled={disabled}
              onPress={() => (rephrasing ? stopRephrasing() : void rephrase())}
            />
          ) : null}
          {open ? (
            <Pressable
              accessibilityRole={onModel ? "button" : "text"}
              accessibilityLabel={`Model: ${model}`}
              disabled={!onModel}
              onPress={onModel && (() => release(onModel))}
              style={styles.model}
            >
              <Txt
                variant="label"
                tone="mutedForeground"
                numberOfLines={1}
                style={styles.modelText}
              >
                {model}
              </Txt>
              {onModel ? <Icon icon="disclosure" size={14} tone="mutedForeground" /> : null}
            </Pressable>
          ) : (
            <View style={styles.space} />
          )}
          {open && undoable ? (
            <Button
              label="Undo"
              size="sm"
              tone="ghost"
              accessibilityHint="Brings back the prompt from before the rephrase"
              onPress={() => {
                onPrompt(undoable);
                setRephrased(null);
              }}
            />
          ) : open && context ? (
            <Txt
              variant="caption"
              tone="mutedForeground"
              accessibilityLabel={`Context used: ${context}`}
            >
              {context}
            </Txt>
          ) : null}
          {working && onStop ? (
            <IconButton
              icon="stop"
              label="Stop agent"
              tone={written ? "filled" : "solid"}
              busy={stopping}
              onPress={onStop}
            />
          ) : null}
          {!working || written ? (
            <IconButton
              icon="arrow-up"
              label={sendLabel}
              tone="solid"
              busy={sending}
              disabled={!canSend}
              onPress={onSend}
            />
          ) : null}
        </View>
      </View>
      <Sheet
        open={adding}
        title="Attach"
        onClose={() => setAdding(false)}
        onClosed={() => {
          void picker.current?.();
          picker.current = null;
        }}
      >
        <Group>
          <Row
            icon="photos"
            title="Photos"
            trail="forward"
            onPress={() => {
              picker.current = attachments.pickPhotos;
              setAdding(false);
            }}
          />
          <Row
            icon="file"
            title="Files"
            trail="forward"
            onPress={() => {
              picker.current = attachments.pickFiles;
              setAdding(false);
            }}
          />
        </Group>
      </Sheet>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    box: {
      marginHorizontal: 10,
      marginTop: 6,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      overflow: "hidden",
    },
    tools: {
      position: "absolute",
      left: 2,
      right: 2,
      bottom: 0,
      height: toolsHeight,
      flexDirection: "row",
      alignItems: "center",
      pointerEvents: "box-none",
    },
    space: { flex: 1, pointerEvents: "none" },
    model: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 6,
    },
    modelText: { flexShrink: 1 },
  }),
);
