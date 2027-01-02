import { agentLine } from "@chef/client-runtime/agent-line";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { useState, type ReactNode } from "react";

export function PullRequestWakeUpLinkView({
  repository,
  number,
  url,
}: {
  repository: string;
  number: number;
  url: string;
}) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className="me-3">
      {`Open ${repository}#${number}`}
    </a>
  );
}

export function PullRequestWakeUpRowView({
  summary,
  answerer,
  text,
  children,
}: {
  summary: string;
  answerer: string | null;
  text: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section aria-label="Pull request changed" data-slot="pull-request-wake-up">
      <Collapsible open={open} onOpenChange={setOpen}>
        <Marker render={<CollapsibleTrigger />}>
          <MarkerIcon>
            <IconPullRequest />
          </MarkerIcon>
          <MarkerContent>{`${summary}. ${agentLine(answerer, "is on it")}.`}</MarkerContent>
          <MarkerIcon>
            <IconForward />
          </MarkerIcon>
        </Marker>
        <CollapsibleContent>
          <Marker>
            <MarkerIcon />
            <MarkerContent>{children}</MarkerContent>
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
