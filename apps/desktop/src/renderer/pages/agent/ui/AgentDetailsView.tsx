import { effortLabels } from "@chef/client-runtime/agent-models";
import type { EffortLevel } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { IconDelete } from "@pixilui/icons/react/delete";
import { IconEqualizer } from "@pixilui/icons/react/equalizer";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

const instructionsPreviewLength = 480;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="text-body break-words">{children}</dd>
    </div>
  );
}

function Instructions({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > instructionsPreviewLength;

  if (!text) return <p className="text-body text-muted-foreground">No instructions yet.</p>;

  return (
    <div className="flex flex-col items-start gap-2">
      <p id="agent-instructions-text" className="text-body break-words whitespace-pre-wrap">
        {long && !expanded ? `${text.slice(0, instructionsPreviewLength).trimEnd()}…` : text}
      </p>
      {long && (
        <Button
          type="button"
          variant="link"
          size="xs"
          aria-expanded={expanded}
          aria-controls="agent-instructions-text"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show less" : "Show all instructions"}
        </Button>
      )}
    </div>
  );
}

export function AgentDetailsView({
  agentId,
  description,
  instructions,
  model,
  effort,
  approvals,
  worksIn,
  skills,
  connectors,
  added,
  editable = true,
  onDelete,
}: {
  agentId: string;
  description: string;
  instructions: string;
  model: string;
  effort: EffortLevel | null;
  approvals: string;
  worksIn: string;
  skills: string;
  connectors: string;
  added: string;
  editable?: boolean;
  onDelete(): void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScrollArea className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-6 p-4">
          <div className="flex flex-col gap-2">
            <h3 className="text-caption text-muted-foreground">Description</h3>
            <p className={`text-body break-words ${description ? "" : "text-muted-foreground"}`}>
              {description || "No description yet."}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-caption text-muted-foreground">Instructions</h3>
            <Instructions text={instructions} />
          </div>
          <dl className="flex flex-col gap-5">
            <Fact label="Model">
              {model}
              {effort && (
                <span className="text-muted-foreground"> · {effortLabels[effort]} effort</span>
              )}
            </Fact>
            <Fact label="Approvals">{approvals}</Fact>
            <Fact label="Works in">{worksIn}</Fact>
            <Fact label="Skills">{skills}</Fact>
            <Fact label="Connectors">{connectors}</Fact>
            <Fact label="Added">{added}</Fact>
          </dl>
        </div>
      </ScrollArea>
      <div className="flex shrink-0 flex-wrap gap-2 border-t p-3">
        {editable && (
          <Button
            variant="outline"
            size="sm"
            render={<Link to="/settings/agents/$agentId" params={{ agentId }} />}
          >
            <IconEqualizer aria-hidden="true" />
            Edit agent
          </Button>
        )}
        <Button type="button" variant="outline" size="sm" onClick={onDelete}>
          <IconDelete aria-hidden="true" />
          Delete agent
        </Button>
      </div>
    </div>
  );
}
