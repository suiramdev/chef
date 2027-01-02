import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../../../../../lib/theme";
import { AboveKeyboard } from "../../../../../ui/above-keyboard";
import { Button, IconButton } from "../../../../../ui/controls";
import { Banner, Empty } from "../../../../../ui/feedback";
import { Group, Row } from "../../../../../ui/list";
import { NavBar } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";

export function MissingAgentChatView() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <NavBar title="Agent" />
      <Empty icon="chef-hat" title="Agent not found" />
    </View>
  );
}

export function EarlierMessagesView({
  loading,
  onLoad,
}: {
  readonly loading?: boolean;
  readonly onLoad: () => void;
}) {
  const styles = useStyles();

  return (
    <Button
      label="Load earlier messages"
      size="sm"
      tone="ghost"
      busy={loading}
      onPress={onLoad}
      style={styles.older}
    />
  );
}

export function AgentHelloView({
  avatar,
  name,
  description,
}: {
  readonly avatar: ReactNode;
  readonly name: string;
  readonly description?: string;
}) {
  const styles = useStyles();

  return (
    <View style={styles.hello}>
      {avatar}
      <Empty icon="chat" title={`Start a chat with ${name}`} detail={description} />
    </View>
  );
}

export function AgentReadOnlyView() {
  const styles = useStyles();

  return (
    <View style={styles.banner}>
      <Banner
        icon="lock"
        title="This phone can only read"
        detail="Pair it again with Operate access to write to agents."
      />
    </View>
  );
}

export function AgentMessageMenuView({
  open,
  reactions,
  onCopy,
  onReply,
  onClose,
}: {
  readonly open: boolean;
  readonly reactions?: ReactNode;
  readonly onCopy: () => void;
  readonly onReply?: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose}>
      {reactions}
      <Group>
        <Row icon="clipboard" title="Copy" onPress={onCopy} />
        {onReply ? <Row icon="reply" title="Reply" onPress={onReply} /> : null}
      </Group>
    </Sheet>
  );
}

export function AgentChatView({
  name,
  title,
  waiting,
  transcript,
  menu,
  onProfile,
  onWaiting,
  children,
}: {
  readonly name: string;
  readonly title: string;
  readonly waiting?: string;
  readonly transcript: ReactNode;
  readonly menu?: ReactNode;
  readonly onProfile: () => void;
  readonly onWaiting: () => void;
  readonly children: ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <NavBar
        title={name}
        subtitle={title}
        onTitlePress={onProfile}
        actions={<IconButton icon="info" label={`About ${name}`} onPress={onProfile} />}
      />
      {waiting === undefined ? null : (
        <View style={styles.banner}>
          <Banner
            tone="warn"
            icon="question"
            title="Waiting on you"
            detail={waiting}
            action={<Button label="Open" size="sm" onPress={onWaiting} />}
          />
        </View>
      )}
      <AboveKeyboard style={styles.fill}>
        <View style={styles.fill}>{transcript}</View>
        <View style={{ paddingBottom: insets.bottom }}>{children}</View>
      </AboveKeyboard>
      {menu}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    fill: { flex: 1 },
    banner: { paddingHorizontal: 16, paddingBottom: 8 },
    older: { alignSelf: "center" },
    hello: { alignItems: "center", paddingTop: 48 },
  }),
);
