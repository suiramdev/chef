import { latestAgentMessage, requestTitle } from "@chef/client-runtime/inbox";
import type { ThreadProjection } from "@chef/client-runtime/thread-projection";
import { type Bot, type Mission, threadApprovalMode } from "@chef/domain";
import type { PromptContext } from "@chef/protocol";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, type RefObject, useCallback } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import {
  ApprovalRequest,
  AssistantMarkdown,
  useAgentChat,
  useThread,
} from "../../../widgets/chat-transcript";
import { useFocusWhenLost } from "../model/use-focus-when-lost";
import type { InboxEntry } from "../model/use-inbox";
import { useInboxShortcut } from "../model/use-inbox-shortcut";
import {
  InboxFailureView,
  InboxItemCardView,
  InboxLoadingView,
  InboxUnavailableView,
} from "./InboxItemCardView";
import { InboxReply } from "./InboxReply";

type CardProps = {
  entry: InboxEntry;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onSkip?(): void;
};

type Conversation = Pick<ThreadProjection, "entries" | "approvals" | "statusMessage"> & {
  loading: boolean;
  error: string | undefined;
  retry(): void;
};

export function InboxItemCard(props: CardProps) {
  const { mission, agent, item } = props.entry;

  if (mission) return <MissionCard {...props} mission={mission} />;

  return item.place.type === "chat" && agent ? <ChatCard {...props} agent={agent} /> : null;
}

function MissionCard({ mission, ...props }: CardProps & { mission: Mission }) {
  const { view } = useDesktopState();
  const { threadId } = props.entry.item;
  const thread = useThread(mission.id, threadId);
  const markRead = useCallback(
    () => desktop.navigate({ type: "set-mission-read", missionId: mission.id, read: true }),
    [mission.id],
  );

  const project =
    view.status === "ready"
      ? view.snapshot.projects.find(({ id }) => id === mission.projectId)
      : undefined;

  const send = async (prompt: string, context: PromptContext) => {
    await desktop.sendMessage({
      type: "send-message",
      missionId: mission.id,
      threadId,
      prompt,
      context,
      model: mission.model,
      effort: mission.effort,
      effortAuto: mission.effortAuto ?? false,
      approvalMode:
        view.status === "ready"
          ? threadApprovalMode(view.snapshot.threadSettings)
          : mission.approvalMode,
    });
  };

  return (
    <Card
      {...props}
      conversation={thread}
      onMarkRead={markRead}
      reply={
        <InboxReply
          threadId={threadId}
          name={props.entry.name}
          projectId={mission.projectId}
          missionId={mission.id}
          agentAccountId={mission.agentAccountId}
          repositories={project?.repositories}
          onSend={send}
        />
      }
    />
  );
}

function ChatCard({ agent, ...props }: CardProps & { agent: Bot }) {
  const { view } = useDesktopState();
  const { threadId } = props.entry.item;
  const chat = useAgentChat(agent.id, threadId);
  const markRead = useCallback(
    () => desktop.navigate({ type: "set-thread-read", missionId: null, threadId, read: true }),
    [threadId],
  );

  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find(({ harnessId }) => harnessId === agent.harnessId)
      : undefined;

  const send = async (prompt: string, context: PromptContext) => {
    await desktop.sendAgentMessage({
      type: "send-agent-message",
      botId: agent.id,
      prompt,
      context,
    });
  };

  return (
    <Card
      {...props}
      conversation={chat}
      onMarkRead={markRead}
      reply={
        <InboxReply
          threadId={threadId}
          name={agent.name}
          chatBotId={agent.id}
          agentAccountId={agent.agentAccountId ?? account?.id ?? null}
          onSend={send}
        />
      }
    />
  );
}

function Card({
  entry,
  titleRef,
  onSkip,
  conversation,
  onMarkRead,
  reply,
}: CardProps & {
  conversation: Conversation;
  onMarkRead(): Promise<void>;
  reply: ReactNode;
}) {
  const { item, name, avatar, place } = entry;
  const { loading, error, retry, statusMessage } = conversation;
  const navigate = useNavigate();
  const now = useMinuteClock();
  const waiting = item.kind === "waiting";
  const missionId = item.place.type === "mission" ? item.place.missionId : null;
  const approval = waiting ? (item.approval ?? conversation.approvals[0]) : undefined;
  const message = latestAgentMessage(conversation.entries);

  useFocusWhenLost(titleRef, approval?.approvalId ?? "");

  const open = () =>
    void (item.place.type === "mission"
      ? navigate({ to: "/missions/$missionId", params: { missionId: item.place.missionId } })
      : navigate({ to: "/agents/$agentId", params: { agentId: item.place.botId } }));

  const markRead = () =>
    void onMarkRead().catch(() => toast.error(`Couldn't mark ${place} as read.`));

  useInboxShortcut("o", open, true);
  useInboxShortcut("m", markRead, !waiting);
  useInboxShortcut("s", () => onSkip?.(), onSkip !== undefined);

  const text = message && (
    <AssistantMarkdown
      missionId={missionId}
      threadId={item.threadId}
      images={message.images}
      text={message.text}
      streaming={false}
    />
  );

  const unavailable = error && <InboxUnavailableView message={error} onRetry={retry} />;

  return (
    <InboxItemCardView
      avatar={avatar}
      name={name}
      place={place}
      chat={item.place.type === "chat"}
      waiting={waiting}
      since={item.since}
      now={now}
      title={approval ? requestTitle(name, approval) : entry.title}
      titleRef={titleRef}
      context={
        waiting && !loading && text ? (
          <div className="text-muted-foreground">{text}</div>
        ) : undefined
      }
      onOpen={open}
      onSkip={onSkip}
      onMarkRead={waiting ? undefined : markRead}
    >
      {loading ? (
        <InboxLoadingView />
      ) : waiting ? (
        <>
          {unavailable}
          {approval && (
            <ApprovalRequest
              key={approval.approvalId}
              missionId={missionId}
              threadId={item.threadId}
              approval={approval}
              bare
            />
          )}
        </>
      ) : (
        <>
          {unavailable}
          {text}
          {item.outcome === "failed" && statusMessage && (
            <InboxFailureView message={statusMessage} />
          )}
          {reply}
        </>
      )}
    </InboxItemCardView>
  );
}
