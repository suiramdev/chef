import {
  exchangeRecipient,
  exchangeSender,
  exchangeSummary,
  type ExchangeItem,
  transcriptBlocks,
  type TranscriptBlock,
} from "@chef/client-runtime/agent-exchange";
import { agentLine } from "@chef/client-runtime/agent-line";
import { unmentionedAttachments } from "@chef/client-runtime/mentions";
import { ownerChangeParts } from "@chef/client-runtime/owner-change";
import { reactionOf, waitingReactions } from "@chef/client-runtime/reactions";
import { formatFullDate } from "@chef/client-runtime/relative-time";
import type {
  AgentLearned,
  Delegation,
  OwnerChange,
  RuleProposal,
  SentAgentMessage,
  StartedMission,
  ThreadMessage,
  ThreadProjection,
} from "@chef/client-runtime/thread-projection";
import {
  agentChangeLabel,
  agentMessageStopReason,
  type AgentReference,
  botAvatar,
  pullRequestWakeUpSummary,
} from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { openBrowserAsync } from "expo-web-browser";
import { memo, type ReactNode, type Ref, useMemo } from "react";
import { FlatList, StyleSheet } from "react-native";

import type { ThreadState } from "../model/use-thread";
import { AttachmentChips, ResponseEmbeds, SentAttachment } from "./attachments";
import { AvatarImage } from "./avatar";
import { Banner, Loading } from "./feedback";
import { GenerativeUi } from "./generative-ui";
import { Markdown } from "./markdown";
import { MentionedText } from "./mentioned-text";
import { ReactionChipView, ReactionsView } from "./reactions-view";
import { WorkTrace } from "./trace";
import {
  EmptyTranscriptView,
  ExchangedMessageView,
  ExchangeView,
  HandOffRowView,
  HandOffsView,
  LearnedView,
  MarkerView,
  MessageView,
  NoTextView,
  ReportRowView,
  RunStateView,
  TasksView,
  TaskView,
  TranscriptBlockView,
  TranscriptStatusView,
} from "./transcript-view";

type Entry = ThreadProjection["entries"][number];

type HandOff = Delegation | StartedMission;

type Block = TranscriptBlock<HandOff>;

const handOffOf = (entry: Entry): HandOff | null =>
  entry.kind === "delegation" || entry.kind === "started-mission" ? entry : null;

export type TranscriptProps = {
  readonly environmentKey: string;
  readonly snapshot: Snapshot | null;
  readonly missionId: string | null;
  readonly threadId: string;
  readonly thread: ThreadState;
  readonly owner: AgentReference | null;
  readonly active: boolean;
  readonly highlight?: string | null;
  readonly start?: ReactNode;
  readonly empty?: ReactNode;
  readonly onHold: (message: ThreadMessage) => void;
  readonly picked?: ReadonlySet<string>;
  readonly onReact?: (message: ThreadMessage, emoji: string) => void;
  readonly onCelebrated?: (message: ThreadMessage, emoji: string) => void;
  readonly onPrompt: (text: string) => void;
  readonly onOpenMission: (missionId: string) => void;
  readonly onOpenRun: (runId: string) => void;
  readonly onOpenChange?: (changeId: string) => void;
  readonly renderProposal?: (proposal: RuleProposal) => ReactNode;
  readonly listRef?: Ref<FlatList<Block>>;
  readonly onAway?: (away: boolean) => void;
};

const avatarOf = (botId: string, snapshot: Snapshot | null) =>
  botAvatar(snapshot?.bots.find((bot) => bot.id === botId) ?? { id: botId, avatar: null });

export function RunState({ status }: { readonly status: Delegation["status"] }) {
  return <RunStateView status={status} />;
}

function HandOffs({
  items,
  snapshot,
  onOpenMission,
  onOpenRun,
}: {
  readonly items: ReadonlyArray<HandOff>;
} & Pick<TranscriptProps, "snapshot" | "onOpenMission" | "onOpenRun">) {
  return (
    <HandOffsView>
      {items.map((item) => {
        if (item.kind === "delegation")
          return (
            <HandOffRowView
              key={item.id}
              icon={item.subagent ? "subagent" : "handoff"}
              title={item.mission}
              status={item.status}
              onPress={() => onOpenRun(item.id)}
            />
          );

        const mission = snapshot?.missions.find((known) => known.id === item.missionId);
        const activity = snapshot?.activity.find((known) => known.missionId === item.missionId);

        return (
          <HandOffRowView
            key={item.id}
            icon="git-fork"
            title={mission?.name ?? "Deleted mission"}
            status={mission ? (activity?.status ?? "completed") : undefined}
            disabled={!mission}
            onPress={() => onOpenMission(item.missionId)}
          />
        );
      })}
    </HandOffsView>
  );
}

export function ownerChangeText(change: OwnerChange, name: string): string {
  const { lead, trail } = ownerChangeParts(change);
  const words = `${lead} ${name}${trail}`;

  return change.note ? `${words}: ${change.note}` : words;
}

function ExchangeDetails({
  item,
  recipient,
  snapshot,
  onOpenMission,
}: {
  readonly item: ExchangeItem;
  readonly recipient: AgentReference | null;
} & Pick<TranscriptProps, "snapshot" | "onOpenMission">) {
  if (item.kind === "report")
    return (item.entry.context?.reports ?? []).map((report) => (
      <ReportRowView
        key={report.reportId}
        name={report.name}
        kind={report.kind}
        onPress={() => onOpenMission(report.missionId)}
      />
    ));

  const from = exchangeSender(item);
  const to = exchangeRecipient(item, recipient);
  const text =
    item.kind === "sent"
      ? (item.entry.text ?? "Its text wasn’t kept.")
      : item.kind === "received"
        ? item.entry.text
        : ownerChangeText(item.entry, "this mission");

  return (
    <ExchangedMessageView
      avatar={
        from.botId === null ? null : (
          <AvatarImage avatar={avatarOf(from.botId, snapshot)} size={18} />
        )
      }
      from={from.name}
      to={to?.name}
      text={text}
    />
  );
}

function Exchange({
  items,
  recipient,
  snapshot,
  onOpenMission,
}: {
  readonly items: ReadonlyArray<ExchangeItem>;
  readonly recipient: AgentReference | null;
} & Pick<TranscriptProps, "snapshot" | "onOpenMission">) {
  const missionName = (id: string) =>
    snapshot?.missions.find((mission) => mission.id === id)?.name ?? "a deleted mission";

  const summary = exchangeSummary(items, {
    recipient,
    mission: missionName,
    handOff: (change) => ownerChangeText(change, missionName(change.missionId)),
  });

  return (
    <ExchangeView summary={summary}>
      {items.map((item) => (
        <ExchangeDetails
          key={item.entry.id}
          item={item}
          recipient={recipient}
          snapshot={snapshot}
          onOpenMission={onOpenMission}
        />
      ))}
    </ExchangeView>
  );
}

function StoppedMessage({ entry }: { readonly entry: SentAgentMessage }) {
  const target = entry.target.type === "agent" ? entry.target.name : "a mission";

  return (
    <MarkerView icon="stop-circle">
      Chef stopped {entry.sender.name} messaging {target}:{" "}
      {entry.stopped ? agentMessageStopReason(entry.stopped) : ""}. A message from you starts fresh.
    </MarkerView>
  );
}

function Learned({
  entry,
  onPress,
}: {
  readonly entry: AgentLearned;
  readonly onPress?: () => void;
}) {
  return (
    <LearnedView
      skill={entry.change.kind === "skill"}
      label={agentChangeLabel(entry.change)}
      summary={entry.change.summary}
      undone={entry.undone}
      onPress={onPress}
    />
  );
}

function Tasks({ tasks }: { readonly tasks: Extract<Entry, { kind: "tasks" }>["tasks"] }) {
  const done = tasks.filter((task) => task.status === "done").length;

  return (
    <TasksView done={done} total={tasks.length}>
      {tasks.map((task) => (
        <TaskView key={task.title} title={task.title} status={task.status} />
      ))}
    </TasksView>
  );
}

function PullRequestNews({
  message,
  answerer,
}: {
  readonly message: ThreadMessage;
  readonly answerer: string | null;
}) {
  const wakeUps = message.context?.pullRequests ?? [];
  const [first] = wakeUps;

  return (
    <MarkerView
      icon="pull-request"
      onPress={first ? () => void openBrowserAsync(first.url) : undefined}
    >
      {wakeUps.map(pullRequestWakeUpSummary).join("; ")}. {agentLine(answerer, "is on it")}.
    </MarkerView>
  );
}

const Message = memo(function Message({
  message,
  live,
  ...props
}: {
  readonly message: ThreadMessage;
  readonly live: boolean;
} & Pick<
  TranscriptProps,
  | "environmentKey"
  | "missionId"
  | "threadId"
  | "snapshot"
  | "onHold"
  | "onReact"
  | "picked"
  | "onCelebrated"
  | "highlight"
>) {
  const { environmentKey, missionId, threadId, snapshot, onHold, onReact } = props;
  const mine = message.role === "user" && message.author.type === "person";
  const person = mine && message.author.type === "person" ? message.author.name : null;
  const attachments = message.context?.attachments ?? [];
  const apart = message.context ? unmentionedAttachments(message.context) : [];
  const agent =
    !mine && message.agentReply && message.author.type === "bot" ? message.author : null;

  const waiting = waitingReactions(snapshot?.heldMessages ?? [], message.messageId);
  const reactions = [...new Set([...message.reactions, ...waiting])];
  const found = Boolean(
    props.highlight && message.text.toLowerCase().includes(props.highlight.toLowerCase()),
  );

  const body = mine ? (
    <MentionedText
      text={message.text}
      mentions={message.context?.mentions ?? []}
      attachments={attachments}
      snapshot={snapshot}
      renderAttachment={(attachment) => (
        <SentAttachment
          inline
          attachment={attachment}
          environmentKey={environmentKey}
          missionId={missionId}
          threadId={threadId}
        />
      )}
    />
  ) : message.text ? (
    <Markdown text={message.text} />
  ) : (
    <NoTextView live={live} />
  );

  return (
    <>
      <MessageView
        mine={mine}
        label={`${mine ? "You" : "Agent"}, ${formatFullDate(message.createdAt)}: ${message.text}`}
        person={person}
        agent={agent?.name}
        avatar={agent ? <AvatarImage avatar={avatarOf(agent.botId, snapshot)} size={20} /> : null}
        attachments={
          apart.length > 0 ? (
            <AttachmentChips
              environmentKey={environmentKey}
              missionId={missionId}
              threadId={threadId}
              attachments={apart}
            />
          ) : null
        }
        embeds={
          message.images.length > 0 ? (
            <ResponseEmbeds
              environmentKey={environmentKey}
              missionId={missionId}
              threadId={threadId}
              images={message.images}
            />
          ) : null
        }
        found={found}
        steered={message.steered}
        onHold={() => onHold(message)}
      >
        {body}
      </MessageView>
      {reactions.length > 0 ? (
        <ReactionsView mine={mine}>
          {reactions.map((emoji) => (
            <ReactionChipView
              key={emoji}
              emoji={emoji}
              label={reactionOf(emoji).label}
              waiting={!message.reactions.includes(emoji)}
              picked={props.picked?.has(`${message.messageId}:${emoji}`)}
              onCelebrated={() => props.onCelebrated?.(message, emoji)}
              onPress={onReact ? () => onReact(message, emoji) : undefined}
            />
          ))}
        </ReactionsView>
      ) : null}
    </>
  );
});

function EntryView({ entry, props }: { readonly entry: Entry; readonly props: TranscriptProps }) {
  const { snapshot, owner, active, onPrompt, onOpenChange } = props;

  switch (entry.kind) {
    case "activity":
      return entry.steps.length === 0 ? null : <WorkTrace activity={entry} />;
    case "message": {
      const live = active && !entry.complete;

      if (entry.author.type === "chef" && entry.context?.pullRequests?.length)
        return <PullRequestNews message={entry} answerer={owner?.name ?? null} />;

      if (entry.role === "assistant" && !entry.text && live) return null;

      return (
        <Message
          message={entry}
          live={live}
          environmentKey={props.environmentKey}
          missionId={props.missionId}
          threadId={props.threadId}
          snapshot={snapshot}
          highlight={props.highlight}
          onHold={props.onHold}
          onReact={props.onReact}
          picked={props.picked}
          onCelebrated={props.onCelebrated}
        />
      );
    }
    case "interface":
      return <GenerativeUi entry={entry} onPrompt={onPrompt} />;
    case "notice":
      return entry.level === "error" ? (
        <Banner tone="bad" icon="warning" title="Something went wrong" detail={entry.text} />
      ) : (
        <MarkerView icon={entry.level === "warning" ? "warning" : "info"}>{entry.text}</MarkerView>
      );
    case "owner-changed":
      return (
        <MarkerView icon="handoff">
          {ownerChangeText(
            entry,
            entry.missionId === props.missionId
              ? "this mission"
              : (snapshot?.missions.find((mission) => mission.id === entry.missionId)?.name ??
                  "a deleted mission"),
          )}
        </MarkerView>
      );
    case "agent-message":
      return <StoppedMessage entry={entry} />;
    case "agent-learned":
      return (
        <Learned
          entry={entry}
          onPress={onOpenChange ? () => onOpenChange(entry.changeId) : undefined}
        />
      );
    case "rule-proposal":
      return props.renderProposal?.(entry) ?? null;
    case "tasks":
      return <Tasks tasks={entry.tasks} />;
    case "delegation":
    case "started-mission":
      return null;
  }
}

const blockId = (block: Block) =>
  block.kind === "entry"
    ? block.entry.id
    : block.kind === "exchange"
      ? block.exchange.id
      : block.id;

const isEmpty = (block: Block, active: boolean) =>
  block.kind === "entry" &&
  ((block.entry.kind === "activity" && block.entry.steps.length === 0) ||
    (block.entry.kind === "message" &&
      block.entry.role === "assistant" &&
      !block.entry.text &&
      active &&
      !block.entry.complete));

export function Transcript(props: TranscriptProps) {
  const { thread, active, owner, snapshot, listRef, onAway } = props;
  const { entries, status, statusMessage, error, loading, retry } = thread;

  const blocks = useMemo(
    () =>
      transcriptBlocks(entries, handOffOf)
        .filter((block) => !isEmpty(block, active))
        .toReversed(),
    [active, entries],
  );

  const trailing = (
    <TranscriptStatusView
      status={status}
      statusMessage={statusMessage}
      error={error}
      onRetry={retry}
    />
  );

  if (blocks.length === 0)
    return (
      <EmptyTranscriptView>
        {loading && !error ? <Loading label="Restoring conversation" /> : null}
        {!loading && !active && !error ? props.empty : null}
        <TranscriptBlockView>{trailing}</TranscriptBlockView>
      </EmptyTranscriptView>
    );

  return (
    <FlatList
      ref={listRef}
      inverted
      data={blocks}
      keyExtractor={blockId}
      style={styles.fill}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      onScroll={({ nativeEvent }) => onAway?.(nativeEvent.contentOffset.y > 240)}
      scrollEventThrottle={100}
      onScrollToIndexFailed={() => undefined}
      ListHeaderComponent={trailing}
      ListFooterComponent={props.start ? <>{props.start}</> : undefined}
      renderItem={({ item: block }) => (
        <TranscriptBlockView>
          {block.kind === "hand-offs" ? (
            <HandOffs
              items={block.items}
              snapshot={snapshot}
              onOpenMission={props.onOpenMission}
              onOpenRun={props.onOpenRun}
            />
          ) : block.kind === "exchange" ? (
            <Exchange
              items={block.exchange.items}
              recipient={owner}
              snapshot={snapshot}
              onOpenMission={props.onOpenMission}
            />
          ) : (
            <EntryView entry={block.entry} props={props} />
          )}
        </TranscriptBlockView>
      )}
    />
  );
}

export type { Block as TranscriptRowBlock };

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  content: { paddingVertical: 8 },
});
