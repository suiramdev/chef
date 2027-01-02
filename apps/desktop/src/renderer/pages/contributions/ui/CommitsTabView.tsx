import { Button } from "@chef/ui/components/button";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import type { ReactNode } from "react";

import { Ago, copyText, Person } from "./item-parts";

export function CommitRowView({
  sha,
  title,
  author,
  timestamp,
  now,
  url,
  forgeName,
}: {
  sha: string;
  title: string;
  author: string | null;
  timestamp: string;
  now: number;
  url: string | null;
  forgeName: string;
}) {
  const shortSha = sha.slice(0, 7);

  return (
    <li className="flex min-w-0 items-center gap-3 px-4 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-body weight-semibold">{title}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
          <Person name={author} />
          <Ago timestamp={timestamp} now={now} />
        </span>
      </span>
      <WithTooltip label="Copy the full commit">
        <button
          type="button"
          aria-label={`Copy commit ${shortSha}`}
          className="shrink-0 cursor-pointer rounded-control bg-muted px-1.5 py-0.5 font-mono text-caption hover:bg-active focus-visible:outline-2 focus-visible:outline-ring"
          data-sound="off"
          onClick={() => copyText(sha, `Copied ${shortSha}`)}
        >
          {shortSha}
        </button>
      </WithTooltip>
      {url && (
        <WithTooltip label={`Open commit ${shortSha} on ${forgeName}`}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Open commit ${shortSha} on ${forgeName}`}
            render={<a href={url} target="_blank" rel="noopener noreferrer" />}
          >
            <IconArrowUpRight aria-hidden="true" />
          </Button>
        </WithTooltip>
      )}
    </li>
  );
}

export function CommitsTabView({
  shown,
  total,
  url,
  forgeName,
  children,
}: {
  shown: number;
  total: number;
  url: string;
  forgeName: string;
  children?: ReactNode;
}) {
  return (
    <section aria-label="Commits" className="flex flex-col gap-3">
      {shown === 0 ? (
        <p className="text-body text-muted-foreground">No commits.</p>
      ) : (
        <ul className="divide-y rounded-container border">{children}</ul>
      )}
      {total > shown && (
        <p className="text-caption text-muted-foreground">
          {`Showing ${shown} of ${total} commits. `}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            {`See them all on ${forgeName}`}
          </a>
        </p>
      )}
    </section>
  );
}
