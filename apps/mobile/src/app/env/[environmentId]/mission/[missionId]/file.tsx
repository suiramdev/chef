import { formatByteSize } from "@chef/client-runtime/format-bytes";
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";

import { fonts, themed, useColors } from "../../../../../lib/theme";
import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useMission } from "../../../../../model/use-environments";
import { Button, IconButton } from "../../../../../ui/controls";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Txt } from "../../../../../ui/text";
import { toast, toastError } from "../../../../../ui/toast";

export default function FileScreen() {
  const styles = useStyles();
  const colors = useColors();
  const params = useLocalSearchParams<{
    environmentId: string;
    missionId: string;
    repositoryId: string;
    path: string;
  }>();

  const { missionId, repositoryId, path } = params;
  const { environment, mission } = useMission(params.environmentId, missionId);
  const remote = useRemote(
    environment?.key,
    { type: "read-workspace-file", missionId, repositoryId, path },
    "workspace-file",
    { timeoutMs: 60_000 },
  );

  const [draft, setDraft] = useState<string | null>(null);
  const [conflict, setConflict] = useState<"changed" | "deleted" | null>(null);
  const { busy, send } = useSend(environment?.key);
  const file = remote.value?.file;
  const content = file?.content;
  const text = content?.kind === "text" ? content.text : null;
  const changed = draft !== null && draft !== text;
  const editable =
    mission?.archivedAt === null &&
    environment?.state === "connected" &&
    allows(environment, "operate");

  const save = async () => {
    if (draft === null || content?.kind !== "text") return;
    const reply = await send(
      {
        type: "write-workspace-file",
        missionId,
        repositoryId,
        path,
        text: draft,
        version: conflict ? null : content.version,
      },
      "workspace-file-written",
      { timeoutMs: 60_000 },
    );

    if (!reply) return;

    if (reply.result.kind === "conflict") {
      setConflict(reply.result.reason);
      toastError(
        reply.result.reason === "deleted"
          ? "This file was deleted on the server. Save again to put it back."
          : "This file changed on the server. Save again to overwrite it.",
      );

      return;
    }

    await remote.refresh();
    setConflict(null);
    setDraft(null);
    toast("Saved");
  };

  const lines = (draft ?? text ?? "").split("\n").length;

  return (
    <Screen
      scroll={content?.kind === "text"}
      header={
        <NavBar
          title={path.split("/").at(-1)}
          subtitle={[
            path.split("/").slice(0, -1).join("/"),
            file ? formatByteSize(file.size) : null,
          ]
            .filter(Boolean)
            .join(", ")}
          actions={
            text === null ? null : (
              <IconButton
                icon="clipboard"
                label="Copy file"
                onPress={() =>
                  void Clipboard.setStringAsync(draft ?? text).then(() => toast("Copied"))
                }
              />
            )
          }
        />
      }
      footer={
        changed ? (
          <View style={styles.bar}>
            <Txt variant="small" tone="mutedForeground" style={styles.fill}>
              Unsaved changes
            </Txt>
            <Button
              label="Discard"
              size="sm"
              tone="ghost"
              disabled={busy}
              onPress={() => {
                setDraft(null);
                setConflict(null);
                void remote.refresh();
              }}
            />
            <Button
              label={conflict ? "Save anyway" : "Save"}
              size="sm"
              busy={busy}
              onPress={() => void save()}
            />
          </View>
        ) : undefined
      }
    >
      {remote.error && !file ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : !content ? (
        <Loading label="Opening the file" />
      ) : content.kind === "text" ? (
        <ScrollView horizontal keyboardShouldPersistTaps="handled">
          <View style={styles.editor}>
            <Txt style={styles.numbers} tone="mutedForeground" accessible={false}>
              {Array.from({ length: Math.min(lines, 5000) }, (_, index) => index + 1).join("\n")}
            </Txt>
            <TextInput
              accessibilityLabel={`Contents of ${path}`}
              multiline
              scrollEnabled={false}
              editable={editable}
              value={draft ?? content.text}
              onChangeText={setDraft}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              smartInsertDelete={false}
              selectionColor={colors.accent}
              style={styles.text}
            />
          </View>
        </ScrollView>
      ) : content.kind === "image" ? (
        <Image
          source={{ uri: `data:${content.mediaType};base64,${content.data}` }}
          style={styles.fill}
          contentFit="contain"
          accessibilityLabel={path}
        />
      ) : (
        <Empty
          icon="file"
          title={
            content.kind === "too-large"
              ? "This file is too large to show"
              : "No preview for this file"
          }
          detail="Open it on the computer."
        />
      )}
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    bar: { flexDirection: "row", alignItems: "center", gap: 8 },
    editor: { flexDirection: "row", paddingVertical: 8, paddingRight: 24 },
    numbers: {
      width: 48,
      paddingRight: 12,
      textAlign: "right",
      fontFamily: fonts.mono,
      fontSize: 13,
      lineHeight: 22,
    },
    text: {
      minWidth: 320,
      padding: 0,
      color: colors.foreground,
      fontFamily: fonts.mono,
      fontSize: 13,
      lineHeight: 22,
      textAlignVertical: "top",
    },
  }),
);
