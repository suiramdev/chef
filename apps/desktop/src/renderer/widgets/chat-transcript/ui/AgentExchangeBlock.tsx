import {
  type AgentExchange as Exchange,
  exchangeItemId,
  exchangeParticipants,
  exchangeRecipient,
  exchangeSender,
  exchangeSummary,
  type ExchangeItem,
} from "@chef/client-runtime/agent-exchange";
import { formatFullDate } from "@chef/client-runtime/relative-time";
import { type AgentReference, type Bot, piAvatar } from "@chef/domain";
import {
  AgentExchange,
  AgentExchangeContent,
  AgentExchangeMessage,
  AgentExchangeTrigger,
} from "@chef/ui/components/agent-exchange";
import { Link } from "@tanstack/react-router";
import { Match } from "effect";
import { memo, useState, type ReactNode } from "react";

import { useDesktopState } from "../../../shared/api";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { sentTime } from "./MessageActions";
import { MissionReports } from "./MissionReports";
import { ownerChangeParts, OwnerChangeRow } from "./OwnerChangeRow";

type Bots = ReadonlyArray<Pick<Bot, "id" | "avatar">>;

const avatarOf = (agent: AgentReference, bots: Bots) =>
  agent.botId === null ? piAvatar : botAvatarById(bots, agent.botId);

function AgentName({ agent, bots }: { agent: AgentReference; bots: Bots }) {
  const { botId } = agent;

  return botId !== null && bots.some((bot) => bot.id === botId) ? (
    <Link to="/agents/$agentId" params={{ agentId: botId }}>
      {agent.name}
    </Link>
  ) : (
    agent.name
  );
}

function MissionName({ missionId, name }: { missionId: string; name: string | null }) {
  return name === null ? (
    <span>a deleted mission</span>
  ) : (
    <Link to="/missions/$missionId" params={{ missionId }}>
      {name}
    </Link>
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
        <>
          {entry.target.type === "mission" && (
            <p className="text-muted-foreground">
              Posted in{" "}
              <MissionName
                missionId={entry.target.missionId}
                name={missionName(entry.target.missionId)}
              />
            </p>
          )}
          {entry.text ? (
            <ResponseMarkdown text={entry.text} animated={false} />
          ) : (
            <p className="text-muted-foreground">The message text wasn't saved.</p>
          )}
          {entry.ask && <p className="text-muted-foreground">Asked for an answer.</p>}
        </>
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

export const AgentExchangeBlock = memo(function AgentExchangeBlock({
  exchange,
  recipient,
  missionId,
  bots,
}: {
  exchange: Exchange;
  recipient: AgentReference | null;
  missionId: string | null;
  bots: Bots;
}) {
  const [open, setOpen] = useState(false);
  const { view } = useDesktopState();
  const missionName = (id: string) =>
    view.status === "ready"
      ? (view.snapshot.missions.find((mission) => mission.id === id)?.name ?? null)
      : null;

  const summary = exchangeSummary(exchange.items, {
    recipient,
    mission: (id) => (id === missionId ? "this mission" : (missionName(id) ?? "a deleted mission")),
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
    <AgentExchange open={open} onOpenChange={setOpen}>
      <AgentExchangeTrigger
        avatars={participants.slice(0, 3).map((agent) => (
          <AgentAvatar key={agent.botId ?? agent.name} avatar={avatarOf(agent, bots)} />
        ))}
      >
        {summary}
      </AgentExchangeTrigger>
      <AgentExchangeContent aria-label={summary}>
        {exchange.items.map((item) => {
          const sender = exchangeSender(item);
          const to = exchangeRecipient(item, recipient);
          const time = sentTime(itemTime(item));

          return (
            <AgentExchangeMessage
              key={exchangeItemId(item)}
              data-kind={item.kind}
              avatar={<AgentAvatar avatar={avatarOf(sender, bots)} />}
              sender={<AgentName agent={sender} bots={bots} />}
              recipient={to === null ? undefined : <AgentName agent={to} bots={bots} />}
              time={
                time === null ? undefined : (
                  <time dateTime={itemTime(item)} title={formatFullDate(itemTime(item))}>
                    {time}
                  </time>
                )
              }
            >
              <ItemBody item={item} missionId={missionId} missionName={missionName} />
            </AgentExchangeMessage>
          );
        })}
      </AgentExchangeContent>
    </AgentExchange>
  );
});
