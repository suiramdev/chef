import { type PullRequestWakeUp, pullRequestWakeUpSummary } from "@chef/domain";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { useState } from "react";

export function PullRequestWakeUpRow({
  wakeUps,
  answerer,
  text,
}: {
  wakeUps: ReadonlyArray<PullRequestWakeUp>;
  answerer: string;
  text: string;
}) {
  const [open, setOpen] = useState(false);
  const summary = wakeUps.map(pullRequestWakeUpSummary).join("; ");

  return (
    <section aria-label="Pull request changed" data-slot="pull-request-wake-up">
      <Collapsible open={open} onOpenChange={setOpen}>
        <Marker render={<CollapsibleTrigger />}>
          <MarkerIcon>
            <IconPullRequest />
          </MarkerIcon>
          <MarkerContent>{`${summary}. ${answerer} is on it.`}</MarkerContent>
          <MarkerIcon>
            <IconForward />
          </MarkerIcon>
        </Marker>
        <CollapsibleContent>
          <Marker>
            <MarkerIcon />
            <MarkerContent>
              {wakeUps.map((wakeUp) => (
                <a
                  key={wakeUp.wakeUpId}
                  href={wakeUp.url}
                  target="_blank"
                  rel="noreferrer"
                  className="me-3"
                >
                  {`Open ${wakeUp.repository}#${wakeUp.number}`}
                </a>
              ))}
            </MarkerContent>
          </Marker>
          <Marker>
            <MarkerIcon />
            <MarkerContent className="whitespace-pre-wrap">{text}</MarkerContent>
          </Marker>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
