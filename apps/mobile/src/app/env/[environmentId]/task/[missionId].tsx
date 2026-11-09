import { RequestFailed } from "@chef/client-runtime/connection";
import type { TranscriptItem } from "@chef/client-runtime/transcript";
import { threadApprovalMode } from "@chef/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors, radius, space, text } from "../../../../lib/theme";
import { environments } from "../../../../model/environments";
import { useEnvironment } from "../../../../model/use-environments";
import { useThread } from "../../../../model/use-thread";
import { Button, Card, Empty, StatusDot, TransportBadge } from "../../../../ui/primitives";

const toolColors = {
  pending: colors.mutedForeground,
  running: colors.info,
  completed: colors.success,
  failed: colors.destructive,
} as const;

const decisionLabels = {
  allow: "Allowed",
  deny: "Denied",
  withdrawn: "Withdrawn",
} as const;

function TranscriptRow({
  item,
  onDecide,
}: {
  readonly item: TranscriptItem;
  readonly onDecide: (approvalId: string, decision: "allow" | "deny") => void;
}) {
  if (item.kind === "message")
    return (
      <View style={[styles.message, item.role === "user" && styles.userMessage]}>
        <Text style={text.body}>
          {item.text}
          {item.streaming ? " ▍" : ""}
        </Text>
      </View>
    );

  if (item.kind === "tool")
    return (
      <View style={styles.tool}>
        <StatusDot color={toolColors[item.status]} />
        <Text style={text.mono} numberOfLines={1}>
          {item.toolName}
          {item.detail ? ` ${item.detail}` : ""}
        </Text>
      </View>
    );

  if (item.kind === "approval")
    return (
      <Card>
        <Text style={text.label}>Approval · {item.toolName}</Text>
        <Text style={text.mono} numberOfLines={6}>
          {item.input}
        </Text>
        {item.decision ? (
          <Text style={text.muted}>{decisionLabels[item.decision]}</Text>
        ) : (
          <View style={styles.decision}>
            <Button label="Deny" variant="secondary" onPress={() => onDecide(item.id, "deny")} />
            <Button label="Allow once" onPress={() => onDecide(item.id, "allow")} />
          </View>
        )}
      </Card>
    );

  return (
    <Text style={[text.muted, item.status === "failed" && styles.failed]}>
      Run {item.status}
      {item.message ? ` · ${item.message}` : ""}
    </Text>
  );
}

export default function MissionScreen() {
  const params = useLocalSearchParams<{ environmentId: string; missionId: string }>();
  const key = environments.findKey(params.environmentId);
  const environment = useEnvironment(key);
  const { mission, transcript, status, error } = useThread(key, params.missionId);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const connection = key ? environments.connection(key) : null;
  const connected = environment?.state === "connected";
  const running = status === "running" || status === "preparing" || status === "awaiting-approval";

  const send = async () => {
    if (!connection || !mission || prompt.trim() === "") return;
    setSending(true);
    setSendError(null);

    try {
      await connection.call(
        {
          type: "send-message",
          missionId: mission.id,
          prompt: prompt.trim(),
          model: mission.model,
          effort: mission.effort,
          approvalMode: environment?.snapshot
            ? threadApprovalMode(environment.snapshot.threadSettings)
            : mission.approvalMode,
          context: { mentions: [], attachmentIds: [] },
        },
        "thread-ack",
        30_000,
      );

      setPrompt("");
    } catch (cause) {
      setSendError(cause instanceof RequestFailed ? cause.message : "Couldn't send.");
    } finally {
      setSending(false);
    }
  };

  const decide = (approvalId: string, decision: "allow" | "deny") => {
    if (!connection || !mission) return;
    void connection
      .call(
        { type: "respond-approval", missionId: mission.id, approvalId, decision, scope: "once" },
        "thread-ack",
      )
      .catch((cause: unknown) =>
        setSendError(cause instanceof RequestFailed ? cause.message : "Couldn't answer."),
      );
  };

  const cancel = () => {
    if (!connection || !mission) return;
    void connection.call({ type: "cancel-run", missionId: mission.id }, "thread-ack");
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={90}
    >
      <Stack.Screen options={{ title: mission?.name ?? "Mission" }} />
      <View style={styles.banner}>
        <Text style={text.muted} numberOfLines={1}>
          {environment?.label ?? "Unknown environment"}
          {mission?.model ? ` · ${mission.model}` : ""}
          {mission?.effort ? ` · ${mission.effort}` : ""}
        </Text>
        {environment ? <TransportBadge state={environment.state} /> : null}
      </View>
      {error ? <Text style={[styles.failed, styles.inset]}>{error}</Text> : null}
      <FlatList
        data={transcript}
        keyExtractor={(item) => `${item.kind}:${item.id}`}
        renderItem={({ item }) => <TranscriptRow item={item} onDecide={decide} />}
        contentContainerStyle={styles.transcript}
        ListEmptyComponent={
          <Empty title={mission ? "No messages yet" : "Loading…"} body="Events stream here live." />
        }
      />
      <View style={[styles.composer, { paddingBottom: insets.bottom + space.sm }]}>
        {sendError ? <Text style={styles.failed}>{sendError}</Text> : null}
        <TextInput
          value={prompt}
          onChangeText={setPrompt}
          placeholder={connected ? "Send a follow-up…" : "Offline: reconnecting…"}
          placeholderTextColor={colors.mutedForeground}
          editable={connected}
          multiline
          style={styles.input}
        />
        <View style={styles.composerActions}>
          {running ? <Button label="Stop" variant="secondary" onPress={cancel} /> : null}
          <Button
            label="Send"
            busy={sending}
            disabled={!connected || prompt.trim() === ""}
            onPress={() => void send()}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  banner: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  inset: { paddingHorizontal: space.lg, paddingTop: space.sm },
  transcript: { padding: space.lg, gap: space.md },
  message: { gap: space.xs },
  userMessage: {
    alignSelf: "flex-end",
    maxWidth: "85%",
    backgroundColor: colors.muted,
    borderRadius: radius.xl,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  tool: { flexDirection: "row", alignItems: "center", gap: space.sm },
  decision: { flexDirection: "row", gap: space.sm, justifyContent: "flex-end" },
  failed: { color: colors.destructive, fontSize: 13 },
  composer: {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    gap: space.sm,
    backgroundColor: colors.background,
  },
  input: {
    color: colors.foreground,
    backgroundColor: colors.card,
    borderColor: colors.input,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    minHeight: 44,
    maxHeight: 140,
    fontSize: 15,
  },
  composerActions: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
});
