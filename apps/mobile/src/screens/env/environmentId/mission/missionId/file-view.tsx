import { Image } from "expo-image";
import type { ReactNode } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";

import { fonts, themed, useColors } from "../../../../../lib/theme";
import { Button, IconButton } from "../../../../../ui/controls";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Txt } from "../../../../../ui/text";

export function FileStatusView({
  state,
  error,
  onRetry,
}: {
  readonly state: "loading" | "failed" | "too-large" | "binary";
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  if (state === "failed") return <Problem message={error ?? ""} onRetry={onRetry} />;
  if (state === "loading") return <Loading label="Opening the file" />;

  return (
    <Empty
      icon="file"
      title={state === "too-large" ? "This file is too large to show" : "No preview for this file"}
      detail="Open it on the computer."
    />
  );
}

export function TextFileView({
  path,
  text,
  editable,
  onText,
}: {
  readonly path: string;
  readonly text: string;
  readonly editable: boolean;
  readonly onText: (text: string) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const lines = text.split("\n").length;

  return (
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
          value={text}
          onChangeText={onText}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          smartInsertDelete={false}
          selectionColor={colors.accent}
          style={styles.text}
        />
      </View>
    </ScrollView>
  );
}

export function ImageFileView({
  path,
  source,
}: {
  readonly path: string;
  readonly source: string;
}) {
  const styles = useStyles();

  return (
    <Image
      source={{ uri: source }}
      style={styles.fill}
      contentFit="contain"
      accessibilityLabel={path}
    />
  );
}

export function FileScreenView({
  path,
  size,
  scroll,
  changed = false,
  conflict = false,
  busy,
  onCopy,
  onDiscard,
  onSave,
  children,
}: {
  readonly path: string;
  readonly size?: string | null;
  readonly scroll: boolean;
  readonly changed?: boolean;
  readonly conflict?: boolean;
  readonly busy?: boolean;
  readonly onCopy?: () => void;
  readonly onDiscard: () => void;
  readonly onSave: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Screen
      scroll={scroll}
      header={
        <NavBar
          title={path.split("/").at(-1)}
          subtitle={[path.split("/").slice(0, -1).join("/"), size].filter(Boolean).join(", ")}
          actions={
            onCopy ? <IconButton icon="clipboard" label="Copy file" onPress={onCopy} /> : null
          }
        />
      }
      footer={
        changed ? (
          <View style={styles.bar}>
            <Txt variant="small" tone="mutedForeground" style={styles.fill}>
              Unsaved changes
            </Txt>
            <Button label="Discard" size="sm" tone="ghost" disabled={busy} onPress={onDiscard} />
            <Button
              label={conflict ? "Save anyway" : "Save"}
              size="sm"
              busy={busy}
              onPress={onSave}
            />
          </View>
        ) : undefined
      }
    >
      {children}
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
