import { Badge } from "@chef/ui/components/badge";
import { Button } from "@chef/ui/components/button";
import { Spinner } from "@chef/ui/components/spinner";
import { IconSmile } from "@pixilui/icons/react/smile";
import type { ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { Ago, Person } from "./item-parts";

export function CommentCardView({
  author,
  timestamp,
  now,
  verb,
  role,
  body,
  reactions = 0,
  empty,
}: {
  author: string | null;
  timestamp: string;
  now: number;
  verb?: string;
  role: string | null;
  body: string;
  reactions?: number;
  empty?: string;
}) {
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

export function OpenButtonView({
  open,
  noun,
  busy = false,
  onClick,
}: {
  open: boolean;
  noun: string;
  busy?: boolean;
  onClick(): void;
}) {
  return (
    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClick}>
      {busy && <Spinner data-icon="inline-start" aria-hidden />}
      {`${open ? "Close" : "Reopen"} ${noun}`}
    </Button>
  );
}

export function ConversationView({
  description,
  children,
  writeBox,
  noun,
  truncated = false,
  url,
  forgeName,
}: {
  description: ReactNode;
  children: ReactNode;
  writeBox?: ReactNode;
  noun: string;
  truncated?: boolean;
  url: string;
  forgeName: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {description}
      {truncated && (
        <p className="px-4 text-sm text-muted-foreground">
          {"This conversation is too long to show in full. "}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground underline underline-offset-4"
          >
            {`Read all of it on ${forgeName}`}
          </a>
        </p>
      )}
      {children}
      {writeBox ?? (
        <p className="px-4 text-sm text-muted-foreground">{`You can’t comment on this ${noun}.`}</p>
      )}
    </div>
  );
}
