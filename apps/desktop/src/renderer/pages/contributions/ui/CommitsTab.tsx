import { forgeCopy } from "@chef/client-runtime/forge-copy";

import { CommitRowView, CommitsTabView } from "./CommitsTabView";
import { useItem, type PullRequestDetail } from "./item-context";

export function CommitsTab({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { detail, now } = useItem();
  const { commits, commitCount } = pullRequest;
  const { name } = forgeCopy(detail.provider);

  return (
    <CommitsTabView shown={commits.length} total={commitCount} url={detail.url} forgeName={name}>
      {commits.map((commit) => (
        <CommitRowView
          key={commit.sha}
          sha={commit.sha}
          title={commit.title}
          author={commit.author}
          timestamp={commit.createdAt}
          now={now}
          url={commit.url}
          forgeName={name}
        />
      ))}
    </CommitsTabView>
  );
}
