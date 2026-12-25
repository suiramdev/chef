import type { Mission } from "@chef/domain";
import { Image } from "expo-image";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { fonts, themed, useColors } from "../lib/theme";
import type { Attachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { environments } from "../model/environments";
import { editPrompt, insertMention, mentionQuery, type Prompt, promptLimit } from "../model/prompt";
import { messageOf } from "../model/remote";
import { allows } from "../model/use-environments";
import { IconButton, Spinner } from "./controls";
import { Icon } from "./icon";
import { Group, Row } from "./list";
import { MentionPicker } from "./mention-picker";
import { Sheet } from "./sheet";
import { Txt } from "./text";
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
  model,
  onModel,
  context,
  lead,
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
  readonly lead?: ReactNode;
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
  const colors = useColors();
  const [cursor, setCursor] = useState(0);
  const [adding, setAdding] = useState(false);
  const [rephrasing, setRephrasing] = useState<string | null>(null);
  const query = mentionQuery(prompt, Math.min(cursor, prompt.text.length));
  const written = prompt.text.trim() !== "";
  const account = environment?.snapshot?.agentAccounts[0];
  const canRephrase =
    written &&
    environment?.snapshot?.rephraseSettings.enabled === true &&
    allows(environment, "operate");

  const rephrase = async () => {
    if (!environment || !account) return;

    if (rephrasing) {
      setRephrasing(null);
      void environments
        .call(
          environment.key,
          { type: "cancel-rephrase", rephraseId: rephrasing },
          "rephrase-cancelled",
        )
        .catch(() => undefined);

      return;
    }

    const rephraseId = uuid();
    const before = prompt;
    setRephrasing(rephraseId);

    try {
      const reply = await environments.call(
        environment.key,
        {
          type: "rephrase-prompt",
          rephraseId,
          agentAccountId: account.id,
          prompt: prompt.text,
          context: { mentions: prompt.mentions, attachmentIds: attachments.ids },
        },
        "prompt-rephrased",
        90_000,
      );

      onPrompt({
        text: reply.prompt,
        mentions: reply.mentions.flatMap(({ start, end, source }) => {
          const target = before.mentions[source]?.target;

          return target ? [{ start, end, target }] : [];
        }),
      });

      toast("Rephrased", { action: { label: "Undo", onPress: () => onPrompt(before) } });
    } catch (cause) {
      if (!/cancel/i.test(messageOf(cause))) toastError(messageOf(cause));
    } finally {
      setRephrasing(null);
    }
  };

  const canSend = written && !disabled && !attachments.uploading;

  return (
    <View>
      {query && environment ? (
        <MentionPicker
          environment={environment}
          projectId={projectId}
          mission={mission}
          query={query}
          onPick={({ label, target }) => {
            onPrompt(insertMention(prompt, query, label, target));
            setCursor(query.start + label.length + 1);
          }}
        />
      ) : null}
      <View style={styles.box}>
        {attachments.items.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.files}
            keyboardShouldPersistTaps="handled"
          >
            {attachments.items.map((item) => (
              <View key={item.localId} style={styles.file}>
                {item.preview ? (
                  <Image source={{ uri: item.preview }} style={styles.thumb} contentFit="cover" />
                ) : (
                  <Icon icon="file" size={18} />
                )}
                <Txt variant="caption" numberOfLines={1} style={styles.fileName}>
                  {item.name}
                </Txt>
                {item.staged ? null : <Spinner size={13} />}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.name}`}
                  hitSlop={10}
                  onPress={() => attachments.remove(item.localId)}
                >
                  <Icon icon="close" size={15} tone="mutedForeground" />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}
        <TextInput
          accessibilityLabel="Prompt"
          multiline
          autoFocus={autoFocus}
          editable={!disabled}
          value={prompt.text}
          maxLength={promptLimit}
          onChangeText={(text) => {
            setCursor((current) => Math.max(0, current + text.length - prompt.text.length));
            onPrompt(editPrompt(prompt, text));
          }}
          onSelectionChange={({ nativeEvent }) => setCursor(nativeEvent.selection.end)}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          selectionColor={colors.accent}
          style={[styles.input, tall && styles.tall]}
        />
        <View style={styles.tools}>
          <IconButton
            icon="attach"
            label="Attach files"
            disabled={disabled}
            onPress={() => setAdding(true)}
          />
          {canRephrase ? (
            <IconButton
              icon="enhance"
              label={rephrasing ? "Stop rephrasing" : "Rephrase prompt"}
              busy={rephrasing !== null}
              onPress={() => void rephrase()}
            />
          ) : null}
          {lead}
          <Pressable
            accessibilityRole={onModel ? "button" : "text"}
            accessibilityLabel={`Model: ${model}`}
            disabled={!onModel}
            onPress={onModel}
            hitSlop={8}
            style={styles.model}
          >
            <Txt variant="label" numberOfLines={1} style={styles.modelText}>
              {model}
            </Txt>
            {onModel ? <Icon icon="disclosure" size={14} tone="mutedForeground" /> : null}
          </Pressable>
          {context ? (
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
      <Sheet open={adding} title="Attach" onClose={() => setAdding(false)}>
        <Group>
          <Row
            icon="photos"
            title="Photos"
            trail="forward"
            onPress={() => {
              setAdding(false);
              void attachments.pickPhotos();
            }}
          />
          <Row
            icon="file"
            title="Files"
            trail="forward"
            onPress={() => {
              setAdding(false);
              void attachments.pickFiles();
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
      marginTop: 8,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      paddingTop: 6,
      paddingHorizontal: 4,
      paddingBottom: 4,
    },
    input: {
      minHeight: 38,
      maxHeight: 180,
      paddingHorizontal: 14,
      paddingTop: 8,
      paddingBottom: 6,
      color: colors.foreground,
      fontFamily: fonts.regular,
      fontSize: 16,
      lineHeight: 22,
      textAlignVertical: "top",
    },
    tall: { minHeight: 150, maxHeight: 260 },
    tools: { flexDirection: "row", alignItems: "center", minHeight: 44 },
    model: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingLeft: 6,
    },
    modelText: { flexShrink: 1 },
    files: { gap: 8, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4 },
    file: {
      height: 40,
      paddingLeft: 6,
      paddingRight: 10,
      borderRadius: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.active,
    },
    thumb: { width: 28, height: 28, borderRadius: 7 },
    fileName: { maxWidth: 140 },
  }),
);
