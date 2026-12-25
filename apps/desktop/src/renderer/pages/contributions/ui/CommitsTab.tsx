import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { Button } from "@chef/ui/components/button";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";

import { useItem, type PullRequestDetail } from "./item-context";
import { Ago, copyText, Person } from "./item-parts";

const shortSha = (sha: string) => sha.slice(0, 7);

export function CommitsTab({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { detail, now } = useItem();
  const { commits, commitCount } = pullRequest;

  return (
    <section aria-label="Commits" className="flex flex-col gap-3">
      {commits.length === 0 ? (
        <p className="text-sm text-muted-foreground">No commits.</p>
      ) : (
        <ul className="divide-y rounded-xl border">
          {commits.map((commit) => (
            <li key={commit.sha} className="flex min-w-0 items-center gap-3 px-4 py-2.5">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-sm font-medium">{commit.title}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  <Person name={commit.author} />
                  <Ago timestamp={commit.createdAt} now={now} />
                </span>
              </span>
              <button
                type="button"
                aria-label={`Copy commit ${shortSha(commit.sha)}`}
                title="Copy the full commit"
                className="shrink-0 cursor-pointer rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs outline-none hover:bg-active focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => copyText(commit.sha, `Copied ${shortSha(commit.sha)}`)}
              >
                {shortSha(commit.sha)}
              </button>
              {commit.url && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Open commit ${shortSha(commit.sha)} on ${forgeCopy(detail.provider).name}`}
                  render={<a href={commit.url} target="_blank" rel="noopener noreferrer" />}
                >
                  <IconArrowUpRight aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {commitCount > commits.length && (
        <p className="text-xs text-muted-foreground">
          {`Showing ${commits.length} of ${commitCount} commits. `}
          <a
            href={detail.url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            {`See them all on ${forgeCopy(detail.provider).name}`}
          </a>
        </p>
      )}
    </section>
  );
}
