import { inboxQueue, type InboxItem } from "@chef/client-runtime/inbox";
import { useRef, useState } from "react";

import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { ServerScope } from "../../../shared/ui/server-scope";
import { useFocusWhenLost } from "../model/use-focus-when-lost";
import { inboxEntry, useInbox } from "../model/use-inbox";
import { InboxItemCard } from "./InboxItemCard";
import { InboxEmptyView, InboxGroupView, InboxPageView, InboxRowView } from "./InboxPageView";

const nextItems = 3;

export function InboxPage() {
  const state = useDesktopState();
  const items = useInbox();
  const now = useMinuteClock();
  const [skipped, setSkipped] = useState<ReadonlyArray<string>>([]);
  const [currentId, setCurrentId] = useState<string>();
  const [all, setAll] = useState(false);
  const [picks, setPicks] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const queue = inboxQueue(items, skipped);
  const current = queue.find(({ id }) => id === currentId) ?? queue[0];
  const stillSkipped = skipped.filter((id) => items.some((item) => item.id === id));

  if (current?.id !== currentId) setCurrentId(current?.id);
  if (stillSkipped.length !== skipped.length) setSkipped(stillSkipped);

  useFocusWhenLost(title, `${current?.id ?? ""}#${picks}`);

  function pick(id: string) {
    setCurrentId(id);
    setAll(false);
    setPicks((count) => count + 1);
  }

  function skip(id: string) {
    const next = [...skipped.filter((other) => other !== id), id];

    setSkipped(next);
    setCurrentId(inboxQueue(items, next)[0]?.id);
  }

  const rows = (listed: ReadonlyArray<InboxItem>) =>
    listed.map((item) => {
      const entry = inboxEntry(item, state);

      return (
        <InboxRowView
          key={item.id}
          avatar={entry.avatar}
          title={entry.title}
          place={entry.place}
          since={item.since}
          now={now}
          onSelect={() => pick(item.id)}
        />
      );
    });

  const group = (label: string, kind: InboxItem["kind"]) => {
    const listed = items.filter((item) => item.kind === kind);

    return (
      listed.length > 0 && (
        <InboxGroupView title={label} count={listed.length}>
          {rows(listed)}
        </InboxGroupView>
      )
    );
  };

  const next = queue.filter((item) => item !== current).slice(0, nextItems);

  return (
    <InboxPageView count={items.length} all={all} onAllChange={setAll}>
      {!current ? (
        state.view.status === "ready" && <InboxEmptyView titleRef={title} />
      ) : all ? (
        <>
          {group("Waiting for you to continue", "waiting")}
          {group("Finished since you last looked", "ended")}
        </>
      ) : (
        <>
          <ServerScope
            server={state.servers.find(({ info }) => info.id === current.serverId) ?? null}
          >
            <InboxItemCard
              key={current.id}
              entry={inboxEntry(current, state)}
              titleRef={title}
              onSkip={queue.length > 1 ? () => skip(current.id) : undefined}
            />
          </ServerScope>
          {next.length > 0 && <InboxGroupView title="Next">{rows(next)}</InboxGroupView>}
        </>
      )}
    </InboxPageView>
  );
}
