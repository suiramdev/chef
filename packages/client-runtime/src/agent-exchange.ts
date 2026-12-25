import { type AgentReference, nameList } from "@chef/domain";
import { Match } from "effect";

import type {
  OwnerChange,
  SentAgentMessage,
  ThreadMessage,
  ThreadProjection,
} from "./thread-projection";

type Entry = ThreadProjection["entries"][number];

export type ExchangeItem =
  | { kind: "sent"; entry: SentAgentMessage }
  | { kind: "received"; entry: ThreadMessage }
  | { kind: "hand-off"; entry: OwnerChange }
  | { kind: "report"; entry: ThreadMessage };

export type AgentExchange = { id: string; items: ExchangeItem[] };

export const chefParticipant: AgentReference = { botId: null, name: "Chef" };

export function exchangeItem(entry: Entry): ExchangeItem | null {
  return Match.value(entry).pipe(
    Match.when({ kind: "agent-message" }, (sent): ExchangeItem | null =>
      sent.stopped ? null : { kind: "sent", entry: sent },
    ),
    Match.when({ kind: "message" }, (message): ExchangeItem | null => {
      if (message.author.type === "chef" && message.context?.reports?.length)
        return { kind: "report", entry: message };

      return message.role === "user" && message.author.type === "bot"
        ? { kind: "received", entry: message }
        : null;
    }),
    Match.when({ kind: "owner-changed" }, (change): ExchangeItem | null =>
      change.author.type === "bot" ? { kind: "hand-off", entry: change } : null,
    ),
    Match.orElse(() => null),
  );
}

export const exchangeItemId = (item: ExchangeItem) => item.entry.id;

export function exchangeSender(item: ExchangeItem): AgentReference {
  return Match.value(item).pipe(
    Match.discriminatorsExhaustive("kind")({
      sent: ({ entry }) => entry.sender,
      received: ({ entry }) =>
        entry.author.type === "bot"
          ? { botId: entry.author.botId, name: entry.author.name }
          : chefParticipant,
      "hand-off": ({ entry }) =>
        entry.author.type === "bot"
          ? { botId: entry.author.botId, name: entry.author.name }
          : chefParticipant,
      report: () => chefParticipant,
    }),
  );
}

export function exchangeRecipient(
  item: ExchangeItem,
  recipient: AgentReference | null,
): AgentReference | null {
  return Match.value(item).pipe(
    Match.discriminatorsExhaustive("kind")({
      sent: ({ entry }) =>
        entry.target.type === "agent"
          ? { botId: entry.target.botId, name: entry.target.name }
          : null,
      received: () => recipient,
      "hand-off": ({ entry }) => entry.to,
      report: () => recipient,
    }),
  );
}

const participantKey = (agent: AgentReference) => agent.botId ?? `name:${agent.name}`;

export function exchangeParticipants(
  items: ReadonlyArray<ExchangeItem>,
  recipient: AgentReference | null,
): AgentReference[] {
  const participants = new Map<string, AgentReference>();

  for (const item of items)
    for (const agent of [exchangeSender(item), exchangeRecipient(item, recipient)])
      if (agent && !participants.has(participantKey(agent)))
        participants.set(participantKey(agent), agent);

  return [...participants.values()];
}

export type ExchangeNames = {
  recipient: AgentReference | null;
  mission(missionId: string): string;
  handOff(change: OwnerChange): string;
};

function itemSummary(item: ExchangeItem, names: ExchangeNames): string {
  const from = exchangeSender(item).name;

  return Match.value(item).pipe(
    Match.discriminatorsExhaustive("kind")({
      sent: ({ entry }) =>
        entry.target.type === "agent"
          ? `${from} ${entry.ask ? "asked" : "messaged"} ${entry.target.name}`
          : `${from} posted in ${names.mission(entry.target.missionId)}`,
      received: () =>
        names.recipient ? `${from} messaged ${names.recipient.name}` : `Message from ${from}`,
      "hand-off": ({ entry }) => names.handOff(entry),
      report: ({ entry }) => {
        const reports = entry.context?.reports ?? [];
        const [only] = reports;

        return reports.length === 1 && only
          ? `Chef reported on ${names.mission(only.missionId)}`
          : `Chef reported on ${reports.length} missions`;
      },
    }),
  );
}

export function exchangeSummary(items: ReadonlyArray<ExchangeItem>, names: ExchangeNames): string {
  const [only] = items;

  if (items.length === 1 && only) return itemSummary(only, names);

  const messages = items.every((item) => item.kind === "sent" || item.kind === "received");
  const noun = messages ? "messages" : "updates";
  const people = exchangeParticipants(items, names.recipient).map((agent) => agent.name);

  return people.length > 1
    ? `${items.length} ${noun} between ${nameList(people)}`
    : `${items.length} ${noun} from ${people[0] ?? "agents"}`;
}

export type TranscriptBlock<HandOffItem> =
  | { kind: "entry"; entry: Entry; index: number }
  | { kind: "hand-offs"; id: string; index: number; items: HandOffItem[] }
  | { kind: "exchange"; index: number; exchange: AgentExchange };

export function transcriptBlocks<HandOffItem>(
  entries: ReadonlyArray<Entry>,
  handOffOf: (entry: Entry) => HandOffItem | null,
): TranscriptBlock<HandOffItem>[] {
  const blocks: TranscriptBlock<HandOffItem>[] = [];

  entries.forEach((entry, index) => {
    const last = blocks.at(-1);
    const exchanged = exchangeItem(entry);

    if (exchanged) {
      if (last?.kind === "exchange") last.exchange.items.push(exchanged);
      else
        blocks.push({
          kind: "exchange",
          index,
          exchange: { id: `exchange-${entry.id}`, items: [exchanged] },
        });

      return;
    }

    const handOff = handOffOf(entry);

    if (!handOff) return void blocks.push({ kind: "entry", entry, index });

    if (last?.kind === "hand-offs") last.items.push(handOff);
    else blocks.push({ kind: "hand-offs", id: `hand-offs-${entry.id}`, index, items: [handOff] });
  });

  return blocks;
}
