import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Button, IconButton } from "./controls";
import { Icon } from "./icon";
import { Group, Row } from "./list";
import { Sheet } from "./sheet";
import { Txt } from "./text";

const toolsHeight = 46;

export function ComposerView({
  open,
  tall = false,
  editorHeight,
  written,
  model,
  context,
  rephrase = "hidden",
  disabled = false,
  working = false,
  stopping = false,
  sending = false,
  canSend,
  sendLabel = "Send message",
  picker,
  sheet,
  onAttach,
  onRephrase,
  onModel,
  onUndo,
  onStop,
  onSend,
  children,
}: {
  readonly open: boolean;
  readonly tall?: boolean;
  readonly editorHeight: number;
  readonly written: boolean;
  readonly model: string;
  readonly context?: string | null;
  readonly rephrase?: "hidden" | "ready" | "working";
  readonly disabled?: boolean;
  readonly working?: boolean;
  readonly stopping?: boolean;
  readonly sending?: boolean;
  readonly canSend: boolean;
  readonly sendLabel?: string;
  readonly picker?: ReactNode;
  readonly sheet?: ReactNode;
  readonly onAttach: () => void;
  readonly onRephrase: () => void;
  readonly onModel?: () => void;
  readonly onUndo?: () => void;
  readonly onStop?: () => void;
  readonly onSend: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View>
      {picker}
      <View
        style={[
          styles.box,
          {
            height: open ? Math.max(editorHeight, tall ? 120 : 0) + toolsHeight : editorHeight + 2,
          },
        ]}
      >
        {children}
        <View style={styles.tools}>
          <IconButton
            icon="attach"
            label="Attach files"
            disabled={disabled || rephrase === "working"}
            onPress={onAttach}
          />
          {rephrase === "hidden" ? null : (
            <IconButton
              icon={rephrase === "working" ? "stop" : "enhance"}
              label={rephrase === "working" ? "Stop rephrasing" : "Rephrase prompt"}
              disabled={disabled}
              onPress={onRephrase}
            />
          )}
          {open ? (
            <Pressable
              accessibilityRole={onModel ? "button" : "text"}
              accessibilityLabel={`Model: ${model}`}
              disabled={!onModel}
              onPress={onModel}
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
          {open && onUndo ? (
            <Button
              label="Undo"
              size="sm"
              tone="ghost"
              accessibilityHint="Brings back the prompt from before the rephrase"
              onPress={onUndo}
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
      {sheet}
    </View>
  );
}

export function AttachSheetView({
  open,
  onClose,
  onClosed,
  onPhotos,
  onFiles,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onClosed?: () => void;
  readonly onPhotos: () => void;
  readonly onFiles: () => void;
}) {
  return (
    <Sheet open={open} title="Attach" onClose={onClose} onClosed={onClosed}>
      <Group>
        <Row icon="photos" title="Photos" trail="forward" onPress={onPhotos} />
        <Row icon="file" title="Files" trail="forward" onPress={onFiles} />
      </Group>
    </Sheet>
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
