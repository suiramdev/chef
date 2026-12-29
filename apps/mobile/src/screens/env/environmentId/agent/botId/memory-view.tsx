import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, IconButton } from "../../../../../ui/controls";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { Field } from "../../../../../ui/field";
import { Group, Row } from "../../../../../ui/list";
import { NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";

export function MemoryStatusView({
  state,
  error,
  onRetry,
}: {
  readonly state: "loading" | "failed" | "empty";
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  if (state === "failed") return <Problem message={error ?? ""} onRetry={onRetry} />;
  if (state === "loading") return <Loading label="Loading memory" />;

  return (
    <Empty
      icon="memory"
      title="Nothing learned yet"
      detail="Notes the agent keeps for itself show up here."
    />
  );
}

export function MemoryFileView({
  name,
  text,
  onOpen,
}: {
  readonly name: string;
  readonly text: string | null;
  readonly onOpen: () => void;
}) {
  return (
    <Row
      icon="memory"
      title={name}
      detail={text ?? "Too large to show"}
      detailLines={2}
      trail={text === null ? undefined : "forward"}
      onPress={text === null ? undefined : onOpen}
    />
  );
}

export function MemoryFilesView({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <View style={styles.gap} />
      <Group>{children}</Group>
    </>
  );
}

export function MemoryEditorView({
  open,
  name,
  text,
  editable,
  saving,
  deleting,
  busy = false,
  unchanged = false,
  onText,
  onSave,
  onDelete,
  onClose,
}: {
  readonly open: boolean;
  readonly name?: string;
  readonly text: string;
  readonly editable: boolean;
  readonly saving?: boolean;
  readonly deleting?: boolean;
  readonly busy?: boolean;
  readonly unchanged?: boolean;
  readonly onText: (text: string) => void;
  readonly onSave: () => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title={name}
      onClose={onClose}
      footer={
        editable ? (
          <>
            <Button label="Save" busy={saving} disabled={busy || unchanged} onPress={onSave} />
            <Button
              label="Delete"
              tone="destructive"
              busy={deleting}
              disabled={busy}
              onPress={onDelete}
            />
          </>
        ) : undefined
      }
    >
      <View style={styles.form}>
        <Field area editable={editable} value={text} onChangeText={onText} />
      </View>
    </Sheet>
  );
}

export function AgentMemoryView({
  agent,
  refreshing,
  editor,
  onRefresh,
  children,
}: {
  readonly agent: string;
  readonly refreshing?: boolean;
  readonly editor?: ReactNode;
  readonly onRefresh: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Screen
      header={
        <NavBar
          title="Memory"
          subtitle={`What ${agent} learned`}
          actions={
            <IconButton icon="regenerate" label="Refresh" busy={refreshing} onPress={onRefresh} />
          }
        />
      }
    >
      {children}
      {editor}
    </Screen>
  );
}

const styles = StyleSheet.create({ gap: { height: 8 }, form: { paddingHorizontal: 16 } });
