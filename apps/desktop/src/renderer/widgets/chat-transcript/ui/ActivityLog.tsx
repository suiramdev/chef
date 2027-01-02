import { transcriptBlocks } from "@chef/client-runtime/agent-exchange";
import type { ThreadNotice, ThreadProjection } from "@chef/client-runtime/thread-projection";
import { type AgentReference, type Bot, defaultAgentName } from "@chef/domain";
import { Match } from "effect";
import { useMemo } from "react";

import { isLogged } from "../lib/chat-bubbles";
import { ActivityLogView } from "./ActivityLogView";
import { AgentExchangeBlock } from "./AgentExchangeBlock";
import { AgentLearnedRow } from "./AgentLearnedRow";
import { AgentMessageRow } from "./AgentMessageRow";
import { type HandOffItem, HandOffs, LoggedThinking } from "./AgentTraces";
import {
  ChefNoticeView,
  ErrorNoticeView,
  ExtensionNoticeView,
  WithdrawnInterfaceView,
} from "./ChatTranscriptView";
import { OwnerChangeRow } from "./OwnerChangeRow";
import { PullRequestWakeUpRow } from "./PullRequestWakeUpRow";
import { TaskList } from "./TaskList";

type Entry = ThreadProjection["entries"][number];

function noticeParts(text: string): { source: string | null; body: string } {
  const match = /^([\w.@/-]+(?: [\w.@/-]+){0,2}): (.+)$/s.exec(text);

  const [, source, body] = match ?? [];

  return source && body ? { source, body } : { source: null, body: text };
}

function LoggedNotice({ notice }: { notice: ThreadNotice }) {
  if (notice.level === "error") return <ErrorNoticeView text={notice.text} />;

  if (notice.fromChef) return <ChefNoticeView text={notice.text} />;

  const { source, body } = noticeParts(notice.text);

  return (
    <ExtensionNoticeView
      source={source}
      level={notice.level === "warning" ? "warning" : "note"}
      text={body}
    />
  );
}

function handOffItem(entry: ThreadProjection["entries"][number]): HandOffItem | null {
  return Match.value(entry).pipe(
    Match.when({ kind: "delegation" }, (delegation): HandOffItem => ({
      kind: "delegation",
      delegation,
    })),
    Match.when({ kind: "started-mission" }, (started): HandOffItem => ({
      kind: "mission",
      entry: started,
    })),
    Match.orElse(() => null),
  );
}

export function ActivityLog({
  entries,
  missionId,
  answerer,
  bots,
}: {
  entries: ReadonlyArray<Entry>;
  missionId: string | null;
  answerer: AgentReference | null;
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>;
}) {
  const blocks = useMemo(() => transcriptBlocks(entries.filter(isLogged), handOffItem), [entries]);

  const logged = (entry: Entry) =>
    Match.value(entry).pipe(
      Match.discriminatorsExhaustive("kind")({
        activity: (activity) => (
          <LoggedThinking key={activity.id} activity={activity} missionId={missionId} />
        ),
        interface: ({ id, title }) => <WithdrawnInterfaceView key={id} title={title} />,
        notice: (notice) => <LoggedNotice key={notice.id} notice={notice} />,
        "owner-changed": (change) => (
          <OwnerChangeRow
            key={change.id}
            change={change}
            inMission={change.missionId === missionId}
          />
        ),
        "agent-message": (sent) => <AgentMessageRow key={sent.id} entry={sent} bots={bots} />,
        "agent-learned": (learned) => <AgentLearnedRow key={learned.id} entry={learned} />,
        tasks: (tasks) => <TaskList key={tasks.id} entry={tasks} />,
        "rule-proposal": () => null,
        delegation: () => null,
        "started-mission": () => null,
        message: (message) =>
          message.context?.pullRequests?.length ? (
            <PullRequestWakeUpRow
              key={message.id}
              wakeUps={message.context.pullRequests}
              answerer={answerer?.name ?? defaultAgentName}
              text={message.text}
            />
          ) : (
            <ChefNoticeView key={message.id} text={message.text} />
          ),
      }),
    );

  const rows = blocks.flatMap((block) => {
    if (block.kind === "entry") return [logged(block.entry)];

    if (block.kind === "exchange")
      return [
        <AgentExchangeBlock
          key={block.exchange.id}
          exchange={block.exchange}
          recipient={answerer}
          missionId={missionId}
          bots={bots}
        />,
      ];

    return missionId === null ? [<HandOffs key={block.id} items={block.items} />] : [];
  });

  return rows.length > 0 ? <ActivityLogView>{rows}</ActivityLogView> : null;
}
