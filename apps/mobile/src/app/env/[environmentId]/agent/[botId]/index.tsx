import { ellipsize } from "@chef/client-runtime/ellipsize";
import { messageMention } from "@chef/client-runtime/mentions";
import { quickReactions } from "@chef/client-runtime/reactions";
import type { ThreadMessage } from "@chef/client-runtime/thread-projection";
import { botAvatar, missionActivityStatuses, replyExcerptLimit } from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import type { FlatList } from "react-native";

import { useAttachments } from "../../../../../model/attachments";
import { environments } from "../../../../../model/environments";
import { effortText, modelLabel, useModels } from "../../../../../model/models";
import { seedAgentPrompt, takeAgentPrompt } from "../../../../../model/new-mission";
import { emptyPrompt, trimmed, withMention } from "../../../../../model/prompt";
import { useSend } from "../../../../../model/remote";
import { useAgentChat } from "../../../../../model/use-agent-chat";
import { allows, useEnvironment } from "../../../../../model/use-environments";
import { openMission } from "../../../../../model/use-mission-actions";
import { usePromptSuggestion } from "../../../../../model/use-prompt-suggestion";
import { useReactions } from "../../../../../model/use-reactions";
import {
  AgentChatView,
  AgentHelloView,
  AgentMessageMenuView,
  AgentReadOnlyView,
  EarlierMessagesView,
  MissingAgentChatView,
} from "../../../../../screens/env/environmentId/agent/botId/index-view";
import { ApprovalPanel } from "../../../../../ui/approval-panel";
import { AvatarImage, BotAvatar } from "../../../../../ui/avatar";
import { Compacting } from "../../../../../ui/compacting";
import { Composer } from "../../../../../ui/composer";
import { HeldMessages } from "../../../../../ui/held-messages";
import { ReactionBarView, ReactionOptionView } from "../../../../../ui/reactions-view";
import { toast } from "../../../../../ui/toast";
import { Transcript, type TranscriptRowBlock } from "../../../../../ui/transcript";

export default function AgentChatScreen() {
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

  const suggestion = usePromptSuggestion(
    environment,
    bot?.archivedAt === null ? threadId : null,
    chat,
    prompt.text === "",
  );

  useEffect(() => {
    if (!key || !threadId || !connected || !operates) return;

    void environments
      .call(key, { type: "set-thread-read", missionId: null, threadId, read: true }, "ack")
      .catch(() => undefined);
  }, [connected, key, operates, readAt, threadId]);

  const queued = (snapshot?.heldMessages ?? []).filter((entry) => entry.threadId === threadId);
  const reactions = useReactions(key, null, threadId, queued);
  const reacts = operates && connected;

  if (!environment || !bot) return <MissingAgentChatView />;

  const active = ["preparing", "running", "awaiting-approval"].includes(chat.status);
  const statuses = missionActivityStatuses(snapshot?.activity ?? []);
  const waiting = (snapshot?.missions ?? []).filter(
    (mission) => mission.ownerBotId === bot.id && statuses.get(mission.id) === "awaiting-approval",
  );

  const [first] = waiting;
  const [approval] = chat.approvals;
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
    suggestion.dismiss();
    setPrompt(emptyPrompt);
    attachments.clear();
    chat.retry();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const profile = () =>
    router.push({ pathname: "/env/[environmentId]/agent/[botId]/profile", params });

  return (
    <AgentChatView
      name={bot.name}
      title={bot.title}
      waiting={first && (waiting.length === 1 ? first.name : `${waiting.length} missions`)}
      onProfile={profile}
      onWaiting={() => first && openMission(params.environmentId, first.id)}
      transcript={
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
          picked={reactions.picked}
          onCelebrated={reactions.celebrated}
          onReact={reacts ? reactions.react : undefined}
          onPrompt={(text) => void deliver(text)}
          onOpenMission={(id) => openMission(params.environmentId, id)}
          onOpenRun={() => undefined}
          start={
            chat.more ? (
              <EarlierMessagesView loading={chat.loadingOlder} onLoad={chat.loadOlder} />
            ) : undefined
          }
          empty={
            <AgentHelloView
              avatar={<BotAvatar bot={bot} size={92} />}
              name={bot.name}
              description={bot.description}
            />
          }
        />
      }
      menu={
        <AgentMessageMenuView
          open={held !== null}
          reactions={
            reacts && held?.complete && held.text.trim() ? (
              <ReactionBarView>
                {quickReactions.map(({ emoji, label }, index) => (
                  <ReactionOptionView
                    key={emoji}
                    emoji={emoji}
                    label={label}
                    index={index}
                    reacted={held ? reactions.has(held, emoji) : false}
                    onPress={() => {
                      if (held) reactions.react(held, emoji);
                      setHeld(null);
                    }}
                  />
                ))}
              </ReactionBarView>
            ) : null
          }
          onCopy={() => {
            if (held) void Clipboard.setStringAsync(held.text).then(() => toast("Copied"));
            setHeld(null);
          }}
          onReply={
            operates
              ? () => {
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
                }
              : undefined
          }
          onClose={() => setHeld(null)}
        />
      }
    >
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
            suggestion={suggestion.prompt}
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
            onSendAway={async (value, original) => {
              const written = trimmed(value);

              if (await deliver(written.text, attachments.contextOf(written.mentions))) return;
              seedAgentPrompt(bot.id, original);
            }}
          />
        </>
      ) : (
        <AgentReadOnlyView />
      )}
    </AgentChatView>
  );
}
