import { forgeCopy } from "@chef/client-runtime/forge-copy";
import type { ForgeTimelineEntry } from "@chef/domain";
import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconSmile } from "@pixilui/icons/react/smile";
import { useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { useItemMissions, type ItemMission } from "../model/use-item-missions";
import { useItem } from "./item-context";
import { Ago, itemNoun, Person } from "./item-parts";
import { ReviewThread } from "./ReviewThread";
import { MissionEvent, TimelineEvent, VerdictEvent, verdictLabels } from "./TimelineEvent";
import { WriteBox } from "./WriteBox";

type Entry =
  | ForgeTimelineEntry
  | { type: "mission"; id: string; createdAt: string; mission: ItemMission };

function CommentCard({
  author,
  timestamp,
  verb,
  role,
  body,
  reactions = 0,
  empty,
}: {
  author: string | null;
  timestamp: string;
  verb?: string;
  role: string | null;
  body: string;
  reactions?: number;
  empty?: string;
}) {
  const { now } = useItem();

  return (
    <article
      aria-label={`${verb ? "Review" : "Comment"} by ${author ?? "someone"}`}
      className="flex min-w-0 flex-col gap-3 rounded-xl border px-4 py-3"
    >
      <header className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">
          <Person name={author} />
          {verb && <span>{verb}</span>}
          <Ago timestamp={timestamp} now={now} />
        </span>
        {role && <Badge variant="outline">{role}</Badge>}
      </header>
      <div className="min-w-0 text-sm leading-relaxed">
        {body.trim() ? (
          <ResponseMarkdown text={body} />
        ) : (
          <p className="text-muted-foreground">{empty}</p>
        )}
      </div>
      {reactions > 0 && (
        <Badge variant="outline">
          <IconSmile aria-hidden="true" />
          <span className="tabular-nums">{reactions}</span>
          <span className="sr-only">{reactions === 1 ? "reaction" : "reactions"}</span>
        </Badge>
      )}
    </article>
  );
}

function TimelineEntry({ entry }: { entry: Entry }) {
  switch (entry.type) {
    case "comment":
      return (
        <CommentCard
          author={entry.author}
          timestamp={entry.createdAt}
          role={entry.role}
          body={entry.body}
          reactions={entry.reactions}
          empty="This comment is empty."
        />
      );
    case "review":
      return entry.body.trim() ? (
        <CommentCard
          author={entry.author}
          timestamp={entry.createdAt}
          verb={verdictLabels[entry.verdict]}
          role={null}
          body={entry.body}
        />
      ) : (
        <VerdictEvent entry={entry} />
      );
    case "thread":
      return <ReviewThread thread={entry} />;
    case "event":
      return <TimelineEvent entry={entry} />;
    case "mission":
      return <MissionEvent entry={entry.mission} startedAt={entry.createdAt} />;
  }
}

function OpenButton() {
  const { detail, act, announce } = useItem();
  const [busy, setBusy] = useState(false);
  const open = detail.state === "open";
  const noun = itemNoun(detail);

  async function change() {
    setBusy(true);

    try {
      await act({ type: "set-open", open: !open });
      announce(open ? `Closed the ${noun}.` : `Reopened the ${noun}.`);
    } catch (failure) {
      toast.error(`Couldn’t ${open ? "close" : "reopen"} the ${noun}`, {
        description: userMessage(failure),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void change()}>
      {busy && <Spinner data-icon="inline-start" aria-hidden />}
      {`${open ? "Close" : "Reopen"} ${noun}`}
    </Button>
  );
}

export function Conversation() {
  const { detail, act, announce } = useItem();
  const missionsOf = useItemMissions();
  const { name } = forgeCopy(detail.provider);
  const canReopen = detail.viewer.canEdit && detail.state !== "merged";
  const entries: ReadonlyArray<Entry> = [
    ...detail.timeline,
    ...detail.missions.flatMap(({ missionId, startedAt }) =>
      missionsOf([missionId]).map((mission) => ({
        type: "mission" as const,
        id: missionId,
        createdAt: startedAt,
        mission,
      })),
    ),
  ].toSorted((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <CommentCard
        author={detail.author}
        timestamp={detail.createdAt}
        role={detail.role}
        body={detail.body}
        reactions={detail.reactions}
        empty="No description provided."
      />
      {detail.timelineTruncated && (
        <p className="px-4 text-sm text-muted-foreground">
          {"This conversation is too long to show in full. "}
          <a
            href={detail.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground underline underline-offset-4"
          >
            {`Read all of it on ${name}`}
          </a>
        </p>
      )}
      {entries.map((entry) => (
        <TimelineEntry key={`${entry.type}:${entry.id}`} entry={entry} />
      ))}
      {detail.viewer.canComment ? (
        <WriteBox
          label="Comment"
          placeholder="Leave a comment"
          sendLabel="Comment"
          busyLabel="Sending…"
          failure="Your comment wasn’t posted."
          onSend={async (body) => {
            await act({ type: "comment", body });
            announce("Comment sent.");
          }}
        >
          {canReopen && <OpenButton />}
        </WriteBox>
      ) : (
        <p className="px-4 text-sm text-muted-foreground">
          {`You can’t comment on this ${itemNoun(detail)}.`}
        </p>
      )}
    </div>
  );
}
