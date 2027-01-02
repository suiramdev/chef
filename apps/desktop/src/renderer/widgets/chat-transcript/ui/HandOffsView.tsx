import type { ThreadStatus } from "@chef/domain";
import {
  AgentTraceDetail,
  AgentTraceStep,
  AgentTraceSteps,
  AgentTraceThought,
} from "@chef/ui/components/agent-trace";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Speck } from "@chef/ui/components/speck";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconDone } from "@pixilui/icons/react/done";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGauge } from "@pixilui/icons/react/gauge";
import { IconNote } from "@pixilui/icons/react/note";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconReasoning } from "@pixilui/icons/react/reasoning";
import { IconTool } from "@pixilui/icons/react/tool";
import { IconWarning } from "@pixilui/icons/react/warning";
import { useState, type ReactNode } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";

const working = <Speck state="busy" className="size-3" />;
const waiting = <IconProgress aria-hidden="true" className="size-3.5" />;
const stopped = <IconWarning aria-hidden="true" className="size-3.5" />;

const workStatuses: Record<ThreadStatus, { label: string; tone: string; icon: ReactNode }> = {
  preparing: { label: "In progress", tone: "text-primary", icon: working },
  running: { label: "In progress", tone: "text-primary", icon: working },
  "awaiting-approval": { label: "Waiting", tone: "text-muted-foreground", icon: waiting },
  completed: {
    label: "Completed",
    tone: "text-muted-foreground",
    icon: <IconDone aria-hidden="true" className="size-3.5" />,
  },
  failed: { label: "Failed", tone: "text-destructive", icon: stopped },
  cancelled: { label: "Stopped", tone: "text-muted-foreground", icon: stopped },
  interrupted: { label: "Stopped", tone: "text-muted-foreground", icon: stopped },
};

export const workStatusLabel = (status: ThreadStatus) => workStatuses[status].label;

export function WorkStatusView({ status }: { status: ThreadStatus }) {
  const { label, tone, icon } = workStatuses[status];

  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 text-caption ${tone}`}>
      {icon}
      {label}
    </span>
  );
}

export function ClockView({ time }: { time: string }) {
  return <AgentTraceDetail aria-hidden="true">{time}</AgentTraceDetail>;
}

export function DelegationTookView({ took }: { took: string }) {
  return <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{took}</span>;
}

export function DelegationProgressView({ step, clock }: { step: string; clock: ReactNode }) {
  return (
    <span className="flex max-w-48 min-w-0 shrink items-center gap-1.5 text-caption text-muted-foreground">
      <span className="min-w-0 truncate">{step}</span>
      {clock}
    </span>
  );
}

export function DelegationRowView({
  mission,
  status,
  progress,
  onOpen,
}: {
  mission: string;
  status: ThreadStatus;
  progress?: ReactNode;
  onOpen(): void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <IconAgentTeam aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{mission}</span>
      {progress}
      <WorkStatusView status={status} />
    </button>
  );
}

export function HandOffItemView({ children }: { children: ReactNode }) {
  return <li>{children}</li>;
}

export function HandOffsView({
  summary,
  onOpenActivity,
  children,
}: {
  summary: string;
  onOpenActivity(): void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={<section aria-label={summary} data-slot="hand-offs" />}
      className="min-w-0 text-body"
    >
      <div className="flex min-w-0 items-center gap-3 text-caption text-muted-foreground">
        <CollapsibleTrigger
          render={
            <button
              type="button"
              className="inline-flex min-w-0 items-center gap-1.5 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          }
        >
          <IconChecklist aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{summary}</span>
          <IconForward aria-hidden="true" className="size-4 shrink-0" />
        </CollapsibleTrigger>
        <Button type="button" variant="link" size="xs" onClick={onOpenActivity}>
          Open Activity
          <IconArrowRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      </div>
      <CollapsibleContent>
        <ul className="mt-2 flex flex-col gap-1">{children}</ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function RunFailureView({
  message,
  label,
  failed,
}: {
  message: string;
  label: string;
  failed: boolean;
}) {
  if (!failed) return <p className="text-body break-words text-muted-foreground">{message}</p>;

  return (
    <details>
      <summary className="cursor-pointer text-caption text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
        Error details
      </summary>
      <div className="mt-2 overflow-hidden rounded-control border border-border bg-muted">
        <ScrollArea
          className="flex max-h-40 flex-col"
          viewportProps={{ role: "region", "aria-label": label }}
        >
          <pre className="p-2 font-mono text-caption leading-5 whitespace-pre-wrap break-words">
            {message}
          </pre>
        </ScrollArea>
      </div>
    </details>
  );
}

export function DelegatedTaskStepView({
  title,
  took,
  mission,
  tools,
}: {
  title: "Task" | "Mission";
  took?: string;
  mission: string;
  tools: string;
}) {
  return (
    <AgentTraceStep icon={<IconAgentTeam />} title={title} meta={took}>
      <AgentTraceThought>{mission}</AgentTraceThought>
      <p className="text-caption text-muted-foreground">{`Tools: ${tools}`}</p>
    </AgentTraceStep>
  );
}

export function DelegatedEffortStepView({ text }: { text: string }) {
  return (
    <AgentTraceStep icon={<IconGauge />} title="Effort">
      <AgentTraceThought>{text}</AgentTraceThought>
    </AgentTraceStep>
  );
}

export function DelegatedToolStepView({
  title,
  status,
  calls,
}: {
  title: string;
  status: "active" | "complete" | "failed";
  calls: string;
}) {
  return <AgentTraceStep icon={<IconTool />} status={status} title={title} meta={calls} />;
}

export function DelegatedThinkingStepView() {
  return <AgentTraceStep icon={<IconReasoning />} status="active" title="Thinking" />;
}

export function DelegatedAnswerStepView({ text, active }: { text: string; active: boolean }) {
  return (
    <AgentTraceStep
      icon={<IconNote />}
      status={active ? "active" : "complete"}
      title={active ? "Answering" : "Answer"}
    >
      <ResponseMarkdown text={text} streaming={active} />
    </AgentTraceStep>
  );
}

export function DelegatedRunStepsView({
  failure,
  children,
}: {
  failure?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <AgentTraceSteps>{children}</AgentTraceSteps>
      {failure}
    </div>
  );
}
