import {
  type AgentExchange as Exchange,
  exchangeItemId,
  exchangeParticipants,
  exchangeRecipient,
  exchangeSender,
  exchangeSummary,
  type ExchangeItem,
} from "@chef/client-runtime/agent-exchange";
import { ownerChangeParts } from "@chef/client-runtime/owner-change";
import type { AgentReference, Bot } from "@chef/domain";
import { Match } from "effect";
import { memo, useState, type ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import {
  AgentExchangeBlockView,
  AgentExchangeMessageView,
  AgentExchangeNameView,
  AgentExchangeSentView,
} from "./AgentExchangeBlockView";
import { MissionLinkView } from "./AgentMessageRowView";
import { sentTime } from "./MessageActions";
import { MissionReports } from "./MissionReports";
import { OwnerChangeRow } from "./OwnerChangeRow";

type Bots = ReadonlyArray<Pick<Bot, "id" | "avatar">>;

const avatarOf = ({ botId }: AgentReference, bots: Bots) =>
  botId === null ? undefined : <AgentAvatar key={botId} avatar={botAvatarById(bots, botId)} />;

function AgentName({ agent, bots }: { agent: AgentReference; bots: Bots }) {
  const { botId } = agent;

  return (
    <AgentExchangeNameView
      name={agent.name}
      agentId={botId !== null && bots.some((bot) => bot.id === botId) ? botId : undefined}
    />
  );
}

function ItemBody({
  item,
  missionId,
  missionName,
}: {
  item: ExchangeItem;
  missionId: string | null;
  missionName(id: string): string | null;
}): ReactNode {
  return Match.value(item).pipe(
    Match.discriminatorsExhaustive("kind")({
      sent: ({ entry }) => (
        <AgentExchangeSentView
          mission={
            entry.target.type === "mission" ? (
              <MissionLinkView
                name={missionName(entry.target.missionId)}
                missionId={entry.target.missionId}
                deletedLabel="a deleted mission"
              />
            ) : undefined
          }
          text={entry.text}
          ask={entry.ask}
        />
      ),
      received: ({ entry }) => <ResponseMarkdown text={entry.text} animated={false} />,
      "hand-off": ({ entry }) => (
        <OwnerChangeRow change={entry} inMission={entry.missionId === missionId} />
      ),
      report: ({ entry }) => <MissionReports reports={entry.context?.reports ?? []} />,
    }),
  );
}

const itemTime = (item: ExchangeItem) => item.entry.createdAt;

type AgentExchangeBlockProps = {
  exchange: Exchange;
  recipient: AgentReference | null;
  missionId: string | null;
  bots: Bots;
};

function sameExchange(previous: Exchange, next: Exchange): boolean {
  return (
    previous.id === next.id &&
    previous.items.length === next.items.length &&
    previous.items.every((item, index) => item.entry === next.items[index]?.entry)
  );
}

export const AgentExchangeBlock = memo(
  function AgentExchangeBlock({ exchange, recipient, missionId, bots }: AgentExchangeBlockProps) {
    const [open, setOpen] = useState(false);
    const { view } = useDesktopState();
    const missionName = (id: string) =>
      view.status === "ready"
        ? (view.snapshot.missions.find((mission) => mission.id === id)?.name ?? null)
        : null;

    const summary = exchangeSummary(exchange.items, {
      recipient,
      mission: (id) =>
        id === missionId ? "this mission" : (missionName(id) ?? "a deleted mission"),
      handOff: (change) => {
        const { lead, trail } = ownerChangeParts(change);
        const name =
          change.missionId === missionId
            ? "this mission"
            : (missionName(change.missionId) ?? "a deleted mission");

        return `${lead} ${name}${trail}`;
      },
    });

    const participants = exchangeParticipants(exchange.items, recipient);

    return (
      <AgentExchangeBlockView
        open={open}
        summary={summary}
        avatars={participants
          .filter((agent) => agent.botId !== null)
          .slice(0, 3)
          .map((agent) => avatarOf(agent, bots))}
        onOpenChange={setOpen}
      >
        {exchange.items.map((item) => {
          const sender = exchangeSender(item);
          const to = exchangeRecipient(item, recipient);

          return (
            <AgentExchangeMessageView
              key={exchangeItemId(item)}
              kind={item.kind}
              avatar={avatarOf(sender, bots)}
              sender={<AgentName agent={sender} bots={bots} />}
              recipient={to === null ? undefined : <AgentName agent={to} bots={bots} />}
              sentAt={itemTime(item)}
              time={sentTime(itemTime(item))}
            >
              <ItemBody item={item} missionId={missionId} missionName={missionName} />
            </AgentExchangeMessageView>
          );
        })}
      </AgentExchangeBlockView>
    );
  },
  (previous, next) =>
    previous.recipient === next.recipient &&
    previous.missionId === next.missionId &&
    previous.bots === next.bots &&
    sameExchange(previous.exchange, next.exchange),
);
