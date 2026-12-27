import {
  exchangeRecipient,
  exchangeSender,
  exchangeSummary,
  type ExchangeItem,
  transcriptBlocks,
  type TranscriptBlock,
} from "@chef/client-runtime/agent-exchange";
import { agentTrace } from "@chef/client-runtime/agent-trace";
import { formatFullDate } from "@chef/client-runtime/relative-time";
import type {
  AgentLearned,
  Delegation,
  OwnerChange,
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
  defaultAgentName,
  type MissionReportKind,
  piAvatar,
  pullRequestWakeUpSummary,
} from "@chef/domain";
import type { Snapshot } from "@chef/protocol";
import { openBrowserAsync } from "expo-web-browser";
import { memo, type ReactNode, type Ref, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";

import { fonts, themed } from "../lib/theme";
import type { ThreadState } from "../model/use-thread";
import { pluginPagesPrototype } from "../prototype/bridge";
import { ToolCards } from "../prototype/tool-cards";
import { AttachmentChips, ResponseImages } from "./attachments";
import { AvatarImage } from "./avatar";
import { Button, Spinner } from "./controls";
import { Banner, Loading } from "./feedback";
import { GenerativeUi } from "./generative-ui";
import { Icon, type IconName } from "./icon";
import { Markdown } from "./markdown";
import { Txt } from "./text";
import { WorkTrace } from "./trace";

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
  readonly bubbles?: boolean;
  readonly highlight?: string | null;
  readonly start?: ReactNode;
  readonly empty?: ReactNode;
  readonly onHold: (message: ThreadMessage) => void;
  readonly onPrompt: (text: string) => void;
  readonly onOpenMission: (missionId: string) => void;
  readonly onOpenRun: (runId: string) => void;
  readonly onOpenChange?: (changeId: string) => void;
  readonly listRef?: Ref<FlatList<Block>>;
  readonly onAway?: (away: boolean) => void;
};

function avatarOf(agent: AgentReference, snapshot: Snapshot | null) {
  if (agent.botId === null) return piAvatar;

  return botAvatar(
    snapshot?.bots.find((bot) => bot.id === agent.botId) ?? { id: agent.botId, avatar: null },
  );
}

function Marker({
  icon,
  children,
  onPress,
  tone = "mutedForeground",
}: {
  readonly icon: IconName;
  readonly children: ReactNode;
  readonly onPress?: () => void;
  readonly tone?: "mutedForeground" | "removed";
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={styles.marker}
    >
      <Icon icon={icon} size={17} tone={tone} style={styles.markerIcon} />
      <Txt variant="small" tone={tone} style={styles.fill}>
        {children}
      </Txt>
      {onPress ? <Icon icon="forward" size={15} tone="mutedForeground" /> : null}
    </Pressable>
  );
}

const runLabels = {
  preparing: "In progress",
  running: "In progress",
  "awaiting-approval": "Waiting",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Stopped",
} as const;

export function RunState({ status }: { readonly status: Delegation["status"] }) {
  const styles = useStyles();

  return (
    <View style={styles.state}>
      {status === "running" || status === "preparing" ? <Spinner size={13} /> : null}
      <Txt variant="caption" tone={status === "failed" ? "removed" : "mutedForeground"}>
        {runLabels[status]}
      </Txt>
    </View>
  );
}

function HandOffs({
  items,
  snapshot,
  onOpenMission,
  onOpenRun,
}: {
  readonly items: ReadonlyArray<HandOff>;
} & Pick<TranscriptProps, "snapshot" | "onOpenMission" | "onOpenRun">) {
  const styles = useStyles();

  return (
    <View style={styles.handOffs}>
      {items.map((item) => {
        if (item.kind === "delegation")
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => onOpenRun(item.id)}
              style={styles.handOff}
            >
              <Icon
                icon={item.subagent ? "subagent" : "handoff"}
                size={20}
                tone="mutedForeground"
              />
              <Txt variant="small" numberOfLines={1} style={[styles.fill, styles.medium]}>
                {item.mission}
              </Txt>
              <RunState status={item.status} />
            </Pressable>
          );

        const mission = snapshot?.missions.find((known) => known.id === item.missionId);
        const activity = snapshot?.activity.find((known) => known.missionId === item.missionId);

        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            disabled={!mission}
            onPress={() => onOpenMission(item.missionId)}
            style={styles.handOff}
          >
            <Icon icon="git-fork" size={20} tone="mutedForeground" />
            <Txt variant="small" numberOfLines={1} style={[styles.fill, styles.medium]}>
              {mission?.name ?? "Deleted mission"}
            </Txt>
            {mission ? <RunState status={activity?.status ?? "completed"} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const reportLabels: Record<MissionReportKind, string> = {
  done: "Done",
  failed: "Failed",
  waiting: "Waiting on you",
};

export function ownerChangeText(change: OwnerChange, name: string): string {
  const { author, to, from, note } = change;
  const who =
    author.type === "person"
      ? (author.name ?? "You")
      : author.type === "bot"
        ? author.name
        : author.type === "chef"
          ? "Chef"
          : defaultAgentName;

  const words =
    author.type === "bot" && author.botId === to?.botId
      ? `${who} took over ${name}${from ? ` from ${from.name}` : ""}`
      : `${who} handed ${name} to ${to?.name ?? defaultAgentName}`;

  return note ? `${words}: ${note}` : words;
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
  const styles = useStyles();

  if (item.kind === "report")
    return (item.entry.context?.reports ?? []).map((report) => (
      <Pressable
        key={report.reportId}
        accessibilityRole="button"
        onPress={() => onOpenMission(report.missionId)}
        style={styles.handOff}
      >
        <Icon icon="report" size={18} tone="mutedForeground" />
        <Txt variant="small" numberOfLines={1} style={styles.fill}>
          {report.name}
        </Txt>
        <Txt variant="caption" tone={report.kind === "failed" ? "removed" : "mutedForeground"}>
          {reportLabels[report.kind]}
        </Txt>
      </Pressable>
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
    <View style={styles.exchanged}>
      <View style={styles.state}>
        <AvatarImage avatar={avatarOf(from, snapshot)} size={18} />
        <Txt variant="caption" tone="mutedForeground">
          {from.name}
          {to ? ` to ${to.name}` : ""}
        </Txt>
      </View>
      <Txt variant="small" selectable>
        {text}
      </Txt>
    </View>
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
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const missionName = (id: string) =>
    snapshot?.missions.find((mission) => mission.id === id)?.name ?? "a deleted mission";

  const summary = exchangeSummary(items, {
    recipient,
    mission: missionName,
    handOff: (change) => ownerChangeText(change, missionName(change.missionId)),
  });

  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((shown) => !shown)}
        style={styles.marker}
      >
        <Icon icon="agent-chat" size={17} tone="mutedForeground" style={styles.markerIcon} />
        <Txt variant="small" tone="mutedForeground" style={styles.fill}>
          {summary}
        </Txt>
        <Icon icon={open ? "disclosure" : "forward"} size={15} tone="mutedForeground" />
      </Pressable>
      {open ? (
        <View style={styles.nested}>
          {items.map((item) => (
            <ExchangeDetails
              key={item.entry.id}
              item={item}
              recipient={recipient}
              snapshot={snapshot}
              onOpenMission={onOpenMission}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function StoppedMessage({ entry }: { readonly entry: SentAgentMessage }) {
  const target = entry.target.type === "agent" ? entry.target.name : "a mission";

  return (
    <Marker icon="stop-circle">
      Chef stopped {entry.sender.name} messaging {target}:{" "}
      {entry.stopped ? agentMessageStopReason(entry.stopped) : ""}. A message from you starts fresh.
    </Marker>
  );
}

function Learned({
  entry,
  onPress,
}: {
  readonly entry: AgentLearned;
  readonly onPress?: () => void;
}) {
  const styles = useStyles();

  return (
    <Marker icon={entry.change.kind === "skill" ? "skill" : "memory-add"} onPress={onPress}>
      <Txt variant="small" style={styles.medium}>
        {agentChangeLabel(entry.change)}{" "}
      </Txt>
      {entry.change.summary}
      {entry.undone ? " (undone)" : ""}
    </Marker>
  );
}

function Tasks({ tasks }: { readonly tasks: Extract<Entry, { kind: "tasks" }>["tasks"] }) {
  const styles = useStyles();
  const done = tasks.filter((task) => task.status === "done").length;

  return (
    <View style={styles.tasks}>
      <Txt variant="label">
        Tasks{" "}
        <Txt variant="small" tone="mutedForeground">
          {done} of {tasks.length}
        </Txt>
      </Txt>
      {tasks.map((task) => (
        <View key={task.title} style={styles.task}>
          <View style={styles.taskIcon}>
            {task.status === "in-progress" ? (
              <Spinner size={15} tone="foreground" />
            ) : (
              <Icon
                icon={task.status === "done" ? "check" : "progress"}
                size={17}
                tone={task.status === "done" ? "added" : "mutedForeground"}
              />
            )}
          </View>
          <Txt
            variant="small"
            tone={task.status === "in-progress" ? "foreground" : "mutedForeground"}
            style={[styles.fill, task.status === "in-progress" && styles.medium]}
          >
            {task.title}
          </Txt>
        </View>
      ))}
    </View>
  );
}

function PullRequestNews({
  message,
  answerer,
}: {
  readonly message: ThreadMessage;
  readonly answerer: string;
}) {
  const wakeUps = message.context?.pullRequests ?? [];
  const [first] = wakeUps;

  return (
    <Marker
      icon="pull-request"
      onPress={first ? () => void openBrowserAsync(first.url) : undefined}
    >
      {wakeUps.map(pullRequestWakeUpSummary).join("; ")}. {answerer} is on it.
    </Marker>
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
  "environmentKey" | "missionId" | "threadId" | "snapshot" | "bubbles" | "onHold" | "highlight"
>) {
  const styles = useStyles();
  const { environmentKey, missionId, threadId, snapshot, bubbles = false, onHold } = props;
  const mine = message.role === "user" && message.author.type === "person";
  const person = mine && message.author.type === "person" ? message.author.name : null;
  const attachments = message.context?.attachments ?? [];
  const found =
    props.highlight &&
    message.text.toLowerCase().includes(props.highlight.toLowerCase()) &&
    styles.found;

  const body = mine ? (
    <Txt>{message.text}</Txt>
  ) : message.text ? (
    <Markdown text={message.text} />
  ) : (
    <Txt variant="small" tone="mutedForeground">
      {live ? "Waiting for the agent…" : "No response text was returned."}
    </Txt>
  );

  return (
    <Pressable
      accessibilityHint="Hold for message actions"
      accessibilityLabel={`${mine ? "You" : "Agent"}, ${formatFullDate(message.createdAt)}: ${message.text}`}
      delayLongPress={350}
      onLongPress={() => onHold(message)}
      style={mine ? styles.mine : undefined}
    >
      {person ? (
        <Txt variant="caption" tone="mutedForeground">
          {person}
        </Txt>
      ) : null}
      {!mine && message.agentReply && message.author.type === "bot" ? (
        <View style={styles.author}>
          <AvatarImage
            avatar={avatarOf({ botId: message.author.botId, name: message.author.name }, snapshot)}
            size={20}
          />
          <Txt variant="label">{message.author.name}</Txt>
        </View>
      ) : null}
      {attachments.length > 0 ? (
        <AttachmentChips
          environmentKey={environmentKey}
          missionId={missionId}
          threadId={threadId}
          attachments={attachments}
        />
      ) : null}
      <View
        style={[
          mine ? styles.bubble : bubbles ? styles.agentBubble : undefined,
          found || undefined,
        ]}
      >
        {body}
      </View>
      {message.images.length > 0 ? (
        <ResponseImages
          environmentKey={environmentKey}
          missionId={missionId}
          threadId={threadId}
          images={message.images}
        />
      ) : null}
      {message.steered ? (
        <Txt variant="caption" tone="mutedForeground" style={styles.steered}>
          Steered into the reply
        </Txt>
      ) : null}
    </Pressable>
  );
});

function EntryView({ entry, props }: { readonly entry: Entry; readonly props: TranscriptProps }) {
  const { snapshot, owner, active, onPrompt, onOpenChange } = props;

  switch (entry.kind) {
    case "activity":
      return entry.steps.length === 0 ? null : (
        <>
          <WorkTrace activity={entry} />
          {pluginPagesPrototype ? (
            <ToolCards
              view={agentTrace(entry)}
              environmentKey={props.environmentKey}
              missionId={props.missionId}
            />
          ) : null}
        </>
      );
    case "message": {
      const live = active && !entry.complete;

      if (entry.author.type === "chef" && entry.context?.pullRequests?.length)
        return <PullRequestNews message={entry} answerer={owner?.name ?? defaultAgentName} />;

      if (entry.role === "assistant" && !entry.text && live) return null;

      return (
        <Message
          message={entry}
          live={live}
          environmentKey={props.environmentKey}
          missionId={props.missionId}
          threadId={props.threadId}
          snapshot={snapshot}
          bubbles={props.bubbles}
          highlight={props.highlight}
          onHold={props.onHold}
        />
      );
    }
    case "interface":
      return <GenerativeUi entry={entry} onPrompt={onPrompt} />;
    case "notice":
      return entry.level === "error" ? (
        <Banner tone="bad" icon="warning" title="Something went wrong" detail={entry.text} />
      ) : (
        <Marker icon={entry.level === "warning" ? "warning" : "info"}>{entry.text}</Marker>
      );
    case "owner-changed":
      return (
        <Marker icon="handoff">
          {ownerChangeText(
            entry,
            entry.missionId === props.missionId
              ? "this mission"
              : (snapshot?.missions.find((mission) => mission.id === entry.missionId)?.name ??
                  "a deleted mission"),
          )}
        </Marker>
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
  const styles = useStyles();
  const { thread, active, owner, snapshot, listRef, onAway } = props;
  const { entries, status, statusMessage, error, loading, retry } = thread;

  const blocks = useMemo(
    () =>
      transcriptBlocks(entries, handOffOf)
        .filter((block) => !isEmpty(block, active))
        .toReversed(),
    [active, entries],
  );

  const failed = status === "failed" || status === "interrupted";
  const trailing = (
    <View style={styles.trailing}>
      {status === "preparing" ? (
        <View style={styles.state}>
          <Spinner size={14} />
          <Txt variant="small" tone="mutedForeground">
            {statusMessage ?? "Preparing the workspace…"}
          </Txt>
        </View>
      ) : null}
      {failed ? (
        <Banner
          tone="bad"
          icon="warning"
          title={status === "failed" ? "Response failed" : "Response interrupted"}
          detail={statusMessage ?? "Send a message to continue."}
        />
      ) : null}
      {error ? (
        <Banner
          tone="bad"
          icon="warning"
          title="Couldn’t load the conversation"
          detail={error}
          action={<Button label="Retry" size="sm" tone="secondary" onPress={retry} />}
        />
      ) : null}
    </View>
  );

  if (blocks.length === 0)
    return (
      <View style={styles.fill}>
        {loading && !error ? <Loading label="Restoring conversation" /> : null}
        {!loading && !active && !error ? props.empty : null}
        <View style={styles.block}>{trailing}</View>
      </View>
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
        <View style={styles.block}>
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
        </View>
      )}
    />
  );
}

export type { Block as TranscriptRowBlock };

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    medium: { fontFamily: fonts.medium },
    content: { paddingVertical: 8 },
    block: { paddingHorizontal: 16, paddingVertical: 7 },
    trailing: { paddingHorizontal: 16, gap: 10 },
    mine: { alignItems: "flex-end", gap: 6 },
    bubble: {
      maxWidth: "86%",
      paddingVertical: 10,
      paddingHorizontal: 15,
      borderRadius: 20,
      backgroundColor: colors.active,
    },
    agentBubble: {
      alignSelf: "flex-start",
      maxWidth: "92%",
      paddingVertical: 11,
      paddingHorizontal: 15,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    found: { backgroundColor: `${colors.warning}40`, borderRadius: 12 },
    author: { flexDirection: "row", alignItems: "center", gap: 7, paddingBottom: 6 },
    steered: { paddingRight: 6 },
    marker: { minHeight: 30, flexDirection: "row", alignItems: "center", gap: 9 },
    markerIcon: { alignSelf: "flex-start", paddingTop: 6 },
    state: { flexDirection: "row", alignItems: "center", gap: 7 },
    handOffs: { gap: 2 },
    handOff: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 10 },
    nested: {
      marginLeft: 7,
      paddingLeft: 16,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
      gap: 10,
    },
    exchanged: { gap: 3 },
    tasks: {
      padding: 14,
      gap: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    task: { flexDirection: "row", gap: 9 },
    taskIcon: { width: 18, height: 20, alignItems: "center", justifyContent: "center" },
  }),
);
