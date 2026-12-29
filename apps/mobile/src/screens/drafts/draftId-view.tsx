import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Button, IconButton, Segmented, Spinner } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { Field } from "../../ui/field";
import { Group, Row } from "../../ui/list";
import { Markdown } from "../../ui/markdown";
import { NavBar, Screen } from "../../ui/screen";
import { Sheet } from "../../ui/sheet";
import { Txt } from "../../ui/text";

export function DraftNotFoundView() {
  return (
    <Screen header={<NavBar title="Draft" />}>
      <Empty icon="note" title="Draft not found" />
    </Screen>
  );
}

export function DraftView({
  title,
  body,
  untitled,
  mode,
  saving,
  saved,
  editable,
  working,
  mission,
  assist = null,
  assistDetail,
  onTitle,
  onBody,
  onMode,
  onRetrySave,
  onAsk,
  onDelete,
  onStart,
  onOpenMission,
  onUndoAssist,
  onDismissAssist,
  sheets,
}: {
  readonly title: string;
  readonly body: string;
  readonly untitled: string;
  readonly mode: "write" | "read";
  readonly saving: "saved" | "saving" | "failed";
  readonly saved: string;
  readonly editable: boolean;
  readonly working: boolean;
  readonly mission?: string;
  readonly assist?: "working" | "applied" | "failed" | null;
  readonly assistDetail?: string | null;
  readonly onTitle: (title: string) => void;
  readonly onBody: (body: string) => void;
  readonly onMode: (mode: "write" | "read") => void;
  readonly onRetrySave: () => void;
  readonly onAsk?: () => void;
  readonly onDelete: () => void;
  readonly onStart: () => void;
  readonly onOpenMission: () => void;
  readonly onUndoAssist: () => void;
  readonly onDismissAssist: () => void;
  readonly sheets?: ReactNode;
}) {
  const started = mission !== undefined;

  return (
    <Screen
      header={
        <NavBar
          title="Draft"
          subtitle={
            saving === "failed"
              ? "Couldn’t save"
              : saving === "saving"
                ? "Saving…"
                : `Saved ${saved}`
          }
          actions={
            editable ? (
              <>
                {onAsk ? (
                  <IconButton icon="enhance" label="Ask AI" disabled={working} onPress={onAsk} />
                ) : null}
                <IconButton icon="delete" label="Delete draft" onPress={onDelete} />
              </>
            ) : null
          }
        />
      }
      footer={
        <Button
          label={started ? "Start another mission" : "Start mission"}
          tone={started ? "secondary" : "primary"}
          disabled={!editable || working || !`${title}${body}`.trim()}
          onPress={onStart}
        />
      }
    >
      <View style={styles.banners}>
        {saving === "failed" ? (
          <Banner
            tone="bad"
            icon="warning"
            title="Couldn’t save the draft"
            detail="Your changes are still on this phone."
            action={<Button label="Retry" size="sm" onPress={onRetrySave} />}
          />
        ) : null}
        {started ? (
          <Banner
            icon="message-done"
            title="Started as a mission"
            detail={mission}
            action={<Button label="Open" size="sm" tone="secondary" onPress={onOpenMission} />}
          />
        ) : null}
        {assist === "working" ? (
          <Banner
            media={<Spinner size={18} />}
            title="Working on the draft"
            detail={assistDetail}
            action={<Button label="Stop" size="sm" tone="secondary" onPress={onDismissAssist} />}
          />
        ) : assist === "applied" ? (
          <Banner
            tone="good"
            icon="check"
            title="Applied"
            detail={assistDetail}
            action={
              <View style={styles.row}>
                <Button label="Undo" size="sm" tone="ghost" onPress={onUndoAssist} />
                <Button label="Keep" size="sm" tone="secondary" onPress={onDismissAssist} />
              </View>
            }
          />
        ) : assist === "failed" ? (
          <Banner
            tone="bad"
            icon="warning"
            title="Couldn’t change the draft"
            detail={assistDetail}
            action={<Button label="Dismiss" size="sm" tone="secondary" onPress={onDismissAssist} />}
          />
        ) : null}
      </View>
      <Segmented
        value={mode}
        onChange={onMode}
        options={[
          { id: "write", label: "Write" },
          { id: "read", label: "Read" },
        ]}
      />
      {mode === "write" ? (
        <View style={styles.form}>
          <Field
            label="Title"
            value={title}
            editable={editable && !working}
            placeholder={untitled}
            onChangeText={onTitle}
          />
          <Field
            label="What should be done"
            area
            value={body}
            editable={editable && !working}
            placeholder="Markdown works here"
            onChangeText={onBody}
          />
        </View>
      ) : (
        <View style={styles.form}>
          <Txt variant="display">{title || untitled}</Txt>
          {body.trim() ? (
            <Markdown text={body} />
          ) : (
            <Txt tone="mutedForeground">Nothing written yet.</Txt>
          )}
        </View>
      )}
      {sheets}
    </Screen>
  );
}

export function AskAiSheet({
  open,
  instruction,
  model,
  asking = false,
  busy = false,
  onInstruction,
  onModel,
  onAsk,
  onClose,
  modelSheet,
}: {
  readonly open: boolean;
  readonly instruction: string;
  readonly model: string;
  readonly asking?: boolean;
  readonly busy?: boolean;
  readonly onInstruction: (instruction: string) => void;
  readonly onModel: () => void;
  readonly onAsk: () => void;
  readonly onClose: () => void;
  readonly modelSheet?: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      title="Ask AI"
      onClose={onClose}
      footer={
        <Button
          label="Ask AI"
          busy={asking}
          disabled={busy || !instruction.trim()}
          onPress={onAsk}
        />
      }
    >
      <View style={styles.form}>
        <Field
          area
          autoFocus
          label="What should change?"
          value={instruction}
          onChangeText={onInstruction}
          placeholder="For example: cover the edge cases"
          help="It can read this project’s code."
        />
      </View>
      <View style={styles.gap} />
      <Group>
        <Row title="Model" value={model} trail="choose" onPress={onModel} />
      </Group>
      {modelSheet}
    </Sheet>
  );
}

export function DeleteDraftSheet({
  open,
  deleting = false,
  onClose,
  onDelete,
}: {
  readonly open: boolean;
  readonly deleting?: boolean;
  readonly onClose: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Delete this draft?"
      onClose={onClose}
      footer={<Button label="Delete draft" tone="destructive" busy={deleting} onPress={onDelete} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        This can’t be undone. A mission started from it stays.
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  banners: { paddingHorizontal: 16, gap: 8, paddingBottom: 10 },
  row: { flexDirection: "row", gap: 4 },
  form: { paddingHorizontal: 16, gap: 16, paddingTop: 10 },
  gap: { height: 14 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
