import { ellipsize } from "@chef/client-runtime/ellipsize";
import { messageMention } from "@chef/client-runtime/mentions";
import type { ThreadMessage } from "@chef/client-runtime/thread-projection";
import { botAvatar, missionActivityStatuses, replyExcerptLimit } from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../../../../../lib/theme";
import { useAttachments } from "../../../../../model/attachments";
import { environments } from "../../../../../model/environments";
import { effortText, modelLabel, useModels } from "../../../../../model/models";
import { takeAgentPrompt } from "../../../../../model/new-mission";
import { emptyPrompt, trimmed, withMention } from "../../../../../model/prompt";
import { useSend } from "../../../../../model/remote";
import { useAgentChat } from "../../../../../model/use-agent-chat";
import { allows, useEnvironment } from "../../../../../model/use-environments";
import { openMission } from "../../../../../model/use-mission-actions";
import { AboveKeyboard } from "../../../../../ui/above-keyboard";
import { ApprovalPanel } from "../../../../../ui/approval-panel";
import { AvatarImage, BotAvatar } from "../../../../../ui/avatar";
import { Compacting } from "../../../../../ui/compacting";
import { Composer } from "../../../../../ui/composer";
import { Button, IconButton } from "../../../../../ui/controls";
import { Banner, Empty } from "../../../../../ui/feedback";
import { HeldMessages } from "../../../../../ui/held-messages";
import { Group, Row } from "../../../../../ui/list";
import { NavBar } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { toast } from "../../../../../ui/toast";
import { Transcript, type TranscriptRowBlock } from "../../../../../ui/transcript";

export default function AgentChatScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ environmentId: string; botId: string }>();
  const environment = useEnvironment(params.environmentId);
  const snapshot = environment?.snapshot ?? null;
  const bot = snapshot?.bots.find((entry) => entry.id === params.botId);
  const known = snapshot?.threads.find(
    (thread) => thread.botId === params.botId && thread.missionId === null,
  );

  const chat = useAgentChat(environment?.key ?? null, params.botId, known?.id ?? null);
  const list = useRef<FlatList<TranscriptRowBlock>>(null);
  const [prompt, setPrompt] = useState(() => takeAgentPrompt(params.botId) ?? emptyPrompt);
  const [held, setHeld] = useState<ThreadMessage | null>(null);
  const attachments = useAttachments(environment?.key);
  const catalog = useModels(environment);
  const { busy, send } = useSend(environment?.key);
  const stop = useSend(environment?.key);
  const connected = environment?.state === "connected";
  const operates = allows(environment, "operate");
  const key = environment?.key;
  const threadId = chat.threadId;
  const readAt = known?.lastActivityAt;

  useEffect(() => {
    if (!key || !threadId || !connected || !operates) return;

    void environments
      .call(key, { type: "set-thread-read", missionId: null, threadId, read: true }, "ack")
      .catch(() => undefined);
  }, [connected, key, operates, readAt, threadId]);

  if (!environment || !bot)
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <NavBar title="Agent" />
        <Empty icon="chef-hat" title="Agent not found" />
      </View>
    );

  const active = ["preparing", "running", "awaiting-approval"].includes(chat.status);
  const statuses = missionActivityStatuses(snapshot?.activity ?? []);
  const waiting = (snapshot?.missions ?? []).filter(
    (mission) => mission.ownerBotId === bot.id && statuses.get(mission.id) === "awaiting-approval",
  );

  const [first] = waiting;
  const [approval] = chat.approvals;
  const queued = (snapshot?.heldMessages ?? []).filter((entry) => entry.threadId === threadId);
  const usage = chat.contextUsage;

  const deliver = (text: string, context: PromptContext = { mentions: [], attachmentIds: [] }) =>
    send(
      {
        type: "send-agent-message",
        botId: bot.id,
        prompt: text,
        context,
      },
      "agent-message-sent",
      { timeoutMs: 60_000 },
    );

  const submit = async () => {
    const written = trimmed(prompt);

    if (!(await deliver(written.text, attachments.contextOf(written.mentions)))) return;
    setPrompt(emptyPrompt);
    attachments.clear();
    chat.retry();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <NavBar
        title={bot.name}
        subtitle={bot.title}
        onTitlePress={() =>
          router.push({ pathname: "/env/[environmentId]/agent/[botId]/profile", params })
        }
        actions={
          <IconButton
            icon="info"
            label={`About ${bot.name}`}
            onPress={() =>
              router.push({ pathname: "/env/[environmentId]/agent/[botId]/profile", params })
            }
          />
        }
      />
      {first ? (
        <View style={styles.banner}>
          <Banner
            tone="warn"
            icon="question"
            title="Waiting on you"
            detail={waiting.length === 1 ? first.name : `${waiting.length} missions`}
            action={
              <Button
                label="Open"
                size="sm"
                onPress={() => openMission(params.environmentId, first.id)}
              />
            }
          />
        </View>
      ) : null}
      <AboveKeyboard style={styles.fill}>
        <View style={styles.fill}>
          <Transcript
            listRef={list}
            environmentKey={environment.key}
            snapshot={snapshot}
            missionId={null}
            threadId={threadId ?? ""}
            thread={chat}
            owner={{ botId: bot.id, name: bot.name }}
            active={active}
            onHold={setHeld}
            onPrompt={(text) => void deliver(text)}
            onOpenMission={(id) => openMission(params.environmentId, id)}
            onOpenRun={() => undefined}
            start={
              chat.more ? (
                <Button
                  label="Load earlier messages"
                  size="sm"
                  tone="ghost"
                  busy={chat.loadingOlder}
                  onPress={chat.loadOlder}
                  style={styles.older}
                />
              ) : undefined
            }
            empty={
              <View style={styles.hello}>
                <BotAvatar bot={bot} size={92} />
                <Empty
                  icon="chat"
                  title={`Start a chat with ${bot.name}`}
                  detail={bot.description}
                />
              </View>
            }
          />
        </View>
        <View style={{ paddingBottom: insets.bottom }}>
          {approval && threadId && operates && connected ? (
            <ApprovalPanel
              key={approval.approvalId}
              environmentKey={environment.key}
              missionId={null}
              threadId={threadId}
              approval={approval}
              agent={bot.name}
              avatar={<AvatarImage avatar={botAvatar(bot)} size={24} />}
              waiting={chat.approvals.length}
            />
          ) : operates ? (
            <>
              <Compacting environment={environment} threadId={threadId} />
              <HeldMessages messages={queued} />
              <Composer
                environment={environment}
                projectId={null}
                mission={null}
                prompt={prompt}
                onPrompt={setPrompt}
                attachments={attachments}
                placeholder={connected ? `Message ${bot.name}` : "Waiting to reconnect"}
                model={[
                  modelLabel(catalog, bot.model),
                  effortText(bot.effort ?? catalog.standard.effort),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                context={
                  usage ? `${Math.round((usage.usedTokens / usage.contextWindow) * 100)}%` : null
                }
                working={active}
                stopping={stop.busy}
                onStop={() =>
                  threadId &&
                  void stop.send({ type: "cancel-run", missionId: null, threadId }, "thread-ack")
                }
                sending={busy}
                disabled={!connected || busy}
                onSend={() => void submit()}
              />
            </>
          ) : (
            <View style={styles.banner}>
              <Banner
                icon="lock"
                title="This phone can only read"
                detail="Pair it again with Operate access to write to agents."
              />
            </View>
          )}
        </View>
      </AboveKeyboard>
      <Sheet open={held !== null} onClose={() => setHeld(null)}>
        <Group>
          <Row
            icon="clipboard"
            title="Copy"
            onPress={() => {
              if (held) void Clipboard.setStringAsync(held.text).then(() => toast("Copied"));
              setHeld(null);
            }}
          />
          {operates ? (
            <Row
              icon="reply"
              title="Reply"
              onPress={() => {
                if (held)
                  setPrompt(
                    withMention(
                      prompt,
                      messageMention(
                        {
                          type: "message",
                          messageId: held.messageId,
                          role: held.role,
                          excerpt: ellipsize(held.text.trim(), replyExcerptLimit),
                        },
                        held.role === "user" ? "you" : bot.name,
                      ),
                    ),
                  );

                setHeld(null);
              }}
            />
          ) : null}
        </Group>
      </Sheet>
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
