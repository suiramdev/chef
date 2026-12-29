import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, IconButton } from "../../../../../ui/controls";
import { LineCount } from "../../../../../ui/diff-lines-view";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { Txt } from "../../../../../ui/text";

export function DiffStatusView({
  state,
  error,
  onRetry,
}: {
  readonly state: "loading" | "failed" | "not-text" | "unchanged";
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  if (state === "failed") return <Problem message={error ?? ""} onRetry={onRetry} />;
  if (state === "loading") return <Loading label="Reading the diff" />;

  return <Empty icon="diff" title={state === "not-text" ? "Not a text file" : "No text changes"} />;
}

export function DiffScreenView({
  path,
  additions,
  deletions,
  stage,
  staging,
  busy,
  sheet,
  onPrevious,
  onNext,
  steps = false,
  onStage,
  onOpen,
  onDiscard,
  children,
}: {
  readonly path: string;
  readonly additions?: number;
  readonly deletions?: number;
  readonly stage: "Stage" | "Unstage" | "Mark resolved";
  readonly staging?: boolean;
  readonly busy?: boolean;
  readonly sheet?: ReactNode;
  readonly steps?: boolean;
  readonly onPrevious?: () => void;
  readonly onNext?: () => void;
  readonly onStage?: () => void;
  readonly onOpen?: () => void;
  readonly onDiscard?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Screen
      header={
        <NavBar
          title={path.split("/").at(-1) ?? path}
          detail={
            <View style={styles.sub}>
              <Txt variant="caption" tone="mutedForeground" numberOfLines={1} style={styles.shrink}>
                {path.split("/").slice(0, -1).join("/") || "Repository root"}
              </Txt>
              {additions === undefined || deletions === undefined ? null : (
                <LineCount additions={additions} deletions={deletions} />
              )}
            </View>
          }
          actions={
            steps ? (
              <>
                <IconButton
                  icon="chevron-up"
                  label="Previous file"
                  disabled={!onPrevious}
                  onPress={() => onPrevious?.()}
                />
                <IconButton
                  icon="disclosure"
                  label="Next file"
                  disabled={!onNext}
                  onPress={() => onNext?.()}
                />
              </>
            ) : null
          }
        />
      }
      footer={
        <View style={styles.actions}>
          {onStage ? (
            <Button
              label={stage}
              tone="secondary"
              busy={staging}
              disabled={busy}
              style={styles.fill}
              onPress={onStage}
            />
          ) : null}
          {onOpen ? (
            <Button label="Open file" tone="secondary" style={styles.fill} onPress={onOpen} />
          ) : null}
          {onDiscard ? (
            <Button
              label="Discard"
              tone="destructive"
              disabled={busy}
              style={styles.fill}
              onPress={onDiscard}
            />
          ) : null}
        </View>
      }
    >
      {children}
      {sheet}
    </Screen>
  );
}

export function DiscardFileView({
  open,
  name,
  untracked,
  busy,
  onDiscard,
  onClose,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly untracked?: boolean;
  readonly busy?: boolean;
  readonly onDiscard: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={`Discard ${name}?`}
      onClose={onClose}
      footer={
        <Button
          label={untracked ? "Delete file" : "Discard changes"}
          tone="destructive"
          busy={busy}
          onPress={onDiscard}
        />
      }
    >
      <Txt tone="mutedForeground" style={styles.words}>
        This can’t be undone.
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  sub: { flexDirection: "row", gap: 8 },
  actions: { flexDirection: "row", gap: 10 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
