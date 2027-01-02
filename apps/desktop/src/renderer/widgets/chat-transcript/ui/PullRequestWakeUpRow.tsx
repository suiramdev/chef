import { type PullRequestWakeUp, pullRequestWakeUpSummary } from "@chef/domain";

import { PullRequestWakeUpLinkView, PullRequestWakeUpRowView } from "./PullRequestWakeUpRowView";

export function PullRequestWakeUpRow({
  wakeUps,
  answerer,
  text,
}: {
  wakeUps: ReadonlyArray<PullRequestWakeUp>;
  answerer: string | null;
  text: string;
}) {
  return (
    <PullRequestWakeUpRowView
      summary={wakeUps.map(pullRequestWakeUpSummary).join("; ")}
      answerer={answerer}
      text={text}
    >
      {wakeUps.map((wakeUp) => (
        <PullRequestWakeUpLinkView
          key={wakeUp.wakeUpId}
          repository={wakeUp.repository}
          number={wakeUp.number}
          url={wakeUp.url}
        />
      ))}
    </PullRequestWakeUpRowView>
  );
}
