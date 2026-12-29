import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { themed } from "../lib/theme";
import { Button } from "../ui/controls";
import { Group } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { CheckMark } from "./parts";

export function MergeLineView({
  state,
  title,
  note,
  onSee,
  onResolve,
}: {
  readonly state: "pending" | "success" | "failure" | "skipped";
  readonly title: string;
  readonly note?: string;
  readonly onSee?: () => void;
  readonly onResolve?: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.line}>
      <CheckMark state={state} />
      <View style={styles.fill}>
        <Txt variant="label">{title}</Txt>
        {note ? (
          <Txt variant="caption" tone="mutedForeground">
            {note}
          </Txt>
        ) : null}
      </View>
      {onSee ? <Button label="See" size="sm" tone="ghost" onPress={onSee} /> : null}
      {onResolve ? <Button label="Resolve" size="sm" tone="secondary" onPress={onResolve} /> : null}
    </View>
  );
}

export function MergeSheetView({
  open,
  title,
  action,
  busy,
  disabled,
  note,
  onMerge,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly action: string;
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly note: string;
  readonly onMerge: () => void;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      footer={<Button label={action} busy={busy} disabled={disabled} onPress={onMerge} />}
    >
      <Txt variant="small" tone="mutedForeground" style={styles.words}>
        {note}
      </Txt>
      <Group>{children}</Group>
    </Sheet>
  );
}

export function MergeCardView({
  action,
  busy,
  disabled,
  note,
  sheet,
  onReady,
  onMerge,
  children,
}: {
  readonly action?: "ready" | "merge";
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly note?: string;
  readonly sheet?: ReactNode;
  readonly onReady: () => void;
  readonly onMerge: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.card}>
      {children}
      {!action ? null : action === "ready" ? (
        <Button label="Ready for review" busy={busy} disabled={disabled} onPress={onReady} />
      ) : (
        <Button label="Merge" icon="git-merge" disabled={disabled} onPress={onMerge} />
      )}
      {note ? (
        <Txt variant="caption" tone="mutedForeground">
          {note}
        </Txt>
      ) : null}
      {sheet}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 16,
      marginTop: 6,
      padding: 14,
      gap: 12,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
    },
    line: { flexDirection: "row", gap: 10, alignItems: "center" },
    fill: { flex: 1, minWidth: 0 },
    words: { paddingHorizontal: 20, paddingBottom: 12 },
  }),
);
