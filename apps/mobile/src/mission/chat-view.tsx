import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AboveKeyboard } from "../ui/above-keyboard";
import { Button, IconButton } from "../ui/controls";
import { Banner, Empty } from "../ui/feedback";
import { Group, Row } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

export function NoMessagesView() {
  return (
    <Empty
      icon="chat"
      title="No messages yet"
      detail="Send a message to continue this conversation."
    />
  );
}

export function ArchivedNoticeView({
  disabled,
  onRestore,
}: {
  readonly disabled?: boolean;
  readonly onRestore: () => void;
}) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.notice, { paddingBottom: insets.bottom + 12 }]}>
      <Banner
        icon="archive"
        title="This mission is archived"
        detail="Restore it to write to the agent."
        action={<Button label="Restore" size="sm" disabled={disabled} onPress={onRestore} />}
      />
    </View>
  );
}

export function ReadOnlyNoticeView() {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.notice, { paddingBottom: insets.bottom + 12 }]}>
      <Banner
        icon="lock"
        title="This phone can only read"
        detail="Pair it again with Operate access to write to agents."
      />
    </View>
  );
}

export function ChatFooterView({ children }: { readonly children: ReactNode }) {
  const insets = useSafeAreaInsets();

  return <View style={{ paddingBottom: Math.max(insets.bottom, 8) }}>{children}</View>;
}

export function MissionChatView({
  transcript,
  footer,
  onLatest,
  children,
}: {
  readonly transcript: ReactNode;
  readonly footer?: ReactNode;
  readonly onLatest?: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <AboveKeyboard style={styles.fill}>
      <View style={styles.fill}>
        {transcript}
        {onLatest ? (
          <View style={styles.latest}>
            <IconButton icon="arrow-down" label="Jump to latest" tone="solid" onPress={onLatest} />
          </View>
        ) : null}
      </View>
      {footer}
      {children}
    </AboveKeyboard>
  );
}

export function MessageMenuView({
  open,
  operates,
  archived = false,
  forkable = false,
  forking = false,
  busy = false,
  rewindBlocked,
  forkBlocked,
  reactions,
  onCopy,
  onReply,
  onRewind,
  onFork,
  onClose,
}: {
  readonly open: boolean;
  readonly operates: boolean;
  readonly archived?: boolean;
  readonly forkable?: boolean;
  readonly forking?: boolean;
  readonly busy?: boolean;
  readonly rewindBlocked?: string | null;
  readonly forkBlocked?: string | null;
  readonly reactions?: ReactNode;
  readonly onCopy: () => void;
  readonly onReply: () => void;
  readonly onRewind: () => void;
  readonly onFork: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose}>
      {reactions}
      <Group>
        <Row icon="clipboard" title="Copy" onPress={onCopy} />
        {archived || !operates ? null : <Row icon="reply" title="Reply" onPress={onReply} />}
      </Group>
      {operates ? (
        <>
          <View style={styles.gap} />
          <Group>
            {archived ? null : (
              <Row
                icon="rewind"
                title="Rewind to here"
                detail={rewindBlocked ?? "Removes what came after. File changes stay."}
                tone={rewindBlocked ? "dim" : "default"}
                onPress={rewindBlocked ? undefined : onRewind}
              />
            )}
            {forkable ? (
              <Row
                icon="git-fork"
                title={forking ? "Creating the fork…" : "Fork to a new mission"}
                detail={forkBlocked ?? "Keeps this one as it is"}
                tone={forkBlocked || busy ? "dim" : "default"}
                onPress={forkBlocked || busy ? undefined : onFork}
              />
            ) : null}
          </Group>
        </>
      ) : null}
    </Sheet>
  );
}

export function RewindView({
  open,
  from,
  busy,
  onRewind,
  onClose,
}: {
  readonly open: boolean;
  readonly from: "prompt" | "response";
  readonly busy?: boolean;
  readonly onRewind: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      title="Rewind the conversation?"
      onClose={onClose}
      footer={<Button label="Rewind" busy={busy} onPress={onRewind} />}
    >
      <Txt tone="mutedForeground" style={styles.words}>
        {from === "prompt"
          ? "Removes this prompt and everything after it. The prompt goes back to the message box."
          : "Removes everything after this response."}{" "}
        File changes stay. This can’t be undone.
      </Txt>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  latest: { position: "absolute", bottom: 8, alignSelf: "center" },
  notice: { paddingHorizontal: 16, paddingTop: 10 },
  gap: { height: 12 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
