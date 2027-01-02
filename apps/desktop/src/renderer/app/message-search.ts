import type { MessageMatch } from "@chef/domain";
import { messageQueryLimit } from "@chef/protocol";
import { useEffect, useState } from "react";

import {
  desktop,
  localServerId,
  RequestError,
  serverStatusLabels,
  useDesktopState,
  userMessage,
} from "../shared/api";
import { paletteGroupLimit } from "./command-palette";

const shortestQuery = 3;

const typingPause = 150;

type Answer =
  | { status: "found"; messages: ReadonlyArray<MessageMatch>; indexing: boolean }
  | { status: "failed"; reason: string };

export type FoundMessage = MessageMatch & { serverName: string | null };

export type MessageSearch = {
  messages: ReadonlyArray<FoundMessage>;
  searching: boolean;
  indexing: boolean;
  failures: ReadonlyArray<string>;
};

export const bestMatches = (messages: ReadonlyArray<FoundMessage>): ReadonlyArray<FoundMessage> =>
  messages
    .toSorted(
      (left, right) => left.score - right.score || right.createdAt.localeCompare(left.createdAt),
    )
    .slice(0, paletteGroupLimit);

type Place = { id: string; name: string | null; unreachable: string | null };

function failure({ name }: Place, cause: unknown): string {
  if (name === null) return "Couldn't search the messages on this computer.";

  return cause instanceof RequestError
    ? `Couldn't search the messages on ${name}.`
    : userMessage(cause);
}

export function useMessageSearch(typed: string): MessageSearch | null {
  const { servers, local } = useDesktopState();
  const query = typed.trim().slice(0, messageQueryLimit);
  const places: ReadonlyArray<Place> = [
    { id: localServerId, name: null, unreachable: null },
    ...servers
      .filter(({ info }) => info.enabled)
      .map(({ info }) => ({
        id: info.id,
        name: info.name,
        unreachable:
          info.status === "connected"
            ? null
            : `${info.name} wasn't searched: ${serverStatusLabels[info.status].toLowerCase()}`,
      })),
  ];

  const request = JSON.stringify([query, local.connectionLost, places]);
  const [found, setFound] = useState<{ request: string; answers: ReadonlyMap<string, Answer> }>({
    request: "",
    answers: new Map(),
  });

  useEffect(() => {
    if (query.length < shortestQuery) return;
    let current = true;

    const answer = (id: string, given: Answer) => {
      if (current)
        setFound((previous) => ({
          request,
          answers: new Map(previous.request === request ? previous.answers : []).set(id, given),
        }));
    };

    const timer = setTimeout(() => {
      for (const place of places)
        if (place.unreachable !== null)
          answer(place.id, { status: "failed", reason: place.unreachable });
        else
          desktop.searchMessages(query, place.id).then(
            (matches) => answer(place.id, { status: "found", ...matches }),
            (cause: unknown) =>
              answer(place.id, { status: "failed", reason: failure(place, cause) }),
          );
    }, typingPause);

    return () => {
      current = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  if (query.length < shortestQuery) return null;
  const answers = found.request === request ? found.answers : new Map<string, Answer>();
  const given = places.flatMap((place) => {
    const answered = answers.get(place.id);

    return answered ? [{ place, answered }] : [];
  });

  return {
    messages: bestMatches(
      given.flatMap(({ place, answered }) =>
        answered.status === "found"
          ? answered.messages.map((message) => ({ ...message, serverName: place.name }))
          : [],
      ),
    ),
    searching: given.length < places.length,
    indexing: given.some(({ answered }) => answered.status === "found" && answered.indexing),
    failures: given.flatMap(({ answered }) =>
      answered.status === "failed" ? [answered.reason] : [],
    ),
  };
}
