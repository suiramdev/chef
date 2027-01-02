import type { AgentTraceView, TraceKind, TraceStatus } from "@chef/client-runtime/agent-trace";
import type { AgentAvatarId } from "@chef/domain";
import {
  AgentTrace,
  AgentTraceContent,
  AgentTraceDetails,
  AgentTraceField,
  AgentTraceGroup,
  AgentTraceOutcome,
  AgentTraceOutput,
  AgentTraceStep,
  AgentTraceSwap,
  AgentTraceThought,
  AgentTraceTrigger,
} from "@chef/ui/components/agent-trace";
import { Button } from "@chef/ui/components/button";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconBrowse } from "@pixilui/icons/react/browse";
import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconDashboard } from "@pixilui/icons/react/dashboard";
import { IconDeploy } from "@pixilui/icons/react/deploy";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFileEdit } from "@pixilui/icons/react/file-edit";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconGauge } from "@pixilui/icons/react/gauge";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconNote } from "@pixilui/icons/react/note";
import { IconReasoning } from "@pixilui/icons/react/reasoning";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconSendTo } from "@pixilui/icons/react/send-to";
import { IconStopCircle } from "@pixilui/icons/react/stop-circle";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { IconTool } from "@pixilui/icons/react/tool";
import { IconUsers } from "@pixilui/icons/react/users";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { ReactNode } from "react";

import { AgentAvatar } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";

type Outcome = AgentTraceView["outcome"];

const kindIcons: Record<TraceKind, ReactNode> = {
  thought: <IconReasoning />,
  narration: <IconNote />,
  effort: <IconGauge />,
  mission: <IconDeploy />,
  learned: <IconAiBrain />,
  notice: <IconInfo />,
  stopped: <IconWarning />,
  command: <IconTerminal />,
  read: <IconFile />,
  edit: <IconEdit />,
  write: <IconFileEdit />,
  search: <IconSearch />,
  list: <IconFolderOpen />,
  web: <IconBrowse />,
  plan: <IconChecklist />,
  skill: <IconAi />,
  agent: <IconUsers />,
  message: <IconSendTo />,
  interface: <IconDashboard />,
  delegate: <IconAgentTeam />,
  subagent: <IconAgentTeam />,
  tool: <IconTool />,
};

export function AgentNameView({ name, avatar }: { name: string; avatar: AgentAvatarId }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <AgentAvatar avatar={avatar} className="size-3.5 shrink-0 self-center" />
      {name}
    </span>
  );
}

export function StepIconView({ kind, waiting = false }: { kind: TraceKind; waiting?: boolean }) {
  return waiting ? <IconGuardrail /> : kindIcons[kind];
}

export function MessageRecipientView({ ask, children }: { ask: boolean; children: ReactNode }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      {children}
      {ask ? (
        <span className="text-caption text-muted-foreground">Asked for an answer.</span>
      ) : null}
    </span>
  );
}

export function DelegationDetailsView({
  onOpenActivity,
  children,
}: {
  onOpenActivity(): void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {children}
      <Button
        type="button"
        variant="link"
        size="xs"
        className="self-start"
        onClick={onOpenActivity}
      >
        Open in Activity
        <IconArrowRight aria-hidden="true" data-icon="inline-end" />
      </Button>
    </div>
  );
}

export function ThoughtView({ text }: { text: string }) {
  return <AgentTraceThought>{text}</AgentTraceThought>;
}

export function NarrationView({ text }: { text: string }) {
  return (
    <div className="min-w-0 text-muted-foreground">
      <ResponseMarkdown text={text} streaming={false} animated={false} />
    </div>
  );
}

export function EffortDetailsView({
  level,
  previous,
  reason,
}: {
  level: string;
  previous: string;
  reason: string;
}) {
  return (
    <AgentTraceDetails>
      <AgentTraceField label="New level">{level}</AgentTraceField>
      <AgentTraceField label="Previous level">{previous}</AgentTraceField>
      <AgentTraceField label="Why">{reason}</AgentTraceField>
    </AgentTraceDetails>
  );
}

export function MessageDetailsView({
  recipient,
  message,
  result,
  failed,
}: {
  recipient: ReactNode;
  message: string;
  result?: string | null;
  failed: boolean;
}) {
  return (
    <AgentTraceDetails>
      <AgentTraceField label="To">{recipient}</AgentTraceField>
      <AgentTraceField label="Message">
        <span className="whitespace-pre-wrap">{message}</span>
      </AgentTraceField>
      {result ? (
        <AgentTraceField label={failed ? "Error" : "Result"}>
          <AgentTraceOutput>{result}</AgentTraceOutput>
        </AgentTraceField>
      ) : null}
    </AgentTraceDetails>
  );
}

export function CommandDetailsView({ command, output }: { command: string; output: string }) {
  return (
    <AgentTraceDetails>
      <AgentTraceField label="Command">
        <AgentTraceOutput>{command}</AgentTraceOutput>
      </AgentTraceField>
      <AgentTraceField label="Output">
        <AgentTraceOutput>{output}</AgentTraceOutput>
      </AgentTraceField>
    </AgentTraceDetails>
  );
}

export function ToolDetailsView({
  toolName,
  input,
  output,
}: {
  toolName: string;
  input: string;
  output: string;
}) {
  return (
    <AgentTraceDetails>
      <AgentTraceField label="Tool">
        <span className="font-mono text-caption">{toolName}</span>
      </AgentTraceField>
      <AgentTraceField label="Input">
        <AgentTraceOutput>{input}</AgentTraceOutput>
      </AgentTraceField>
      <AgentTraceField label="Output">
        <AgentTraceOutput>{output}</AgentTraceOutput>
      </AgentTraceField>
    </AgentTraceDetails>
  );
}

export function TraceStepView({
  kind,
  status,
  title,
  summary,
  meta,
  defaultOpen,
  children,
}: {
  kind: TraceKind;
  status: TraceStatus;
  title: string;
  summary?: string;
  meta?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <AgentTraceStep
      defaultOpen={defaultOpen}
      icon={<StepIconView kind={kind} waiting={status === "waiting"} />}
      status={status}
      title={title}
      summary={summary}
      meta={meta}
      collapsible
    >
      {children}
    </AgentTraceStep>
  );
}

const cutShort = {
  failed: { tone: "failed", Icon: IconWarning, verb: "Failed" },
  interrupted: { tone: "stopped", Icon: IconWarning, verb: "Interrupted" },
  stopped: { tone: "stopped", Icon: IconStopCircle, verb: "Stopped" },
} as const;

export function FinishedLabelView({
  outcome,
  took,
}: {
  outcome: keyof typeof cutShort | "completed";
  took: string;
}) {
  if (outcome === "completed") return <span>{`Thought for ${took}`}</span>;

  const { tone, Icon, verb } = cutShort[outcome];

  return (
    <AgentTraceOutcome
      tone={tone}
      icon={<Icon aria-hidden="true" />}
    >{`${verb} after ${took}`}</AgentTraceOutcome>
  );
}

export function WaitingLabelView() {
  return (
    <AgentTraceOutcome tone="waiting" icon={<IconGuardrail aria-hidden="true" />}>
      Waiting for your approval
    </AgentTraceOutcome>
  );
}

export function ThinkingLabelView({ seconds }: { seconds: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      Thinking
      {seconds}
    </span>
  );
}

export function SecondsView({ time }: { time: string }) {
  return (
    <span aria-hidden="true" className="tabular-nums">
      {time}
    </span>
  );
}

export function StepGroupView({
  kind,
  waiting,
  title,
  summary,
  failed,
  live,
  children,
}: {
  kind: TraceKind;
  waiting: boolean;
  title: string;
  summary?: string;
  failed: number;
  live: boolean;
  children: ReactNode;
}) {
  return (
    <AgentTraceGroup
      icon={<StepIconView kind={kind} waiting={waiting} />}
      title={title}
      summary={summary}
      failed={failed}
      live={live}
    >
      {children}
    </AgentTraceGroup>
  );
}

export function EarlierStepsView({ label, onShow }: { label: string; onShow(): void }) {
  return (
    <Button type="button" variant="link" size="xs" className="-ms-1.5 self-start" onClick={onShow}>
      {label}
    </Button>
  );
}

export function LoggedThinkingView({
  outcome,
  title,
  cards,
  children,
}: {
  outcome: Outcome;
  title: ReactNode;
  cards?: ReactNode;
  children: ReactNode;
}) {
  const active = outcome === "working" || outcome === "waiting";

  return (
    <AgentTrace
      defaultOpen={active}
      render={<section />}
      data-slot="run-trace"
      aria-label="Agent activity"
      aria-busy={active}
    >
      <AgentTraceTrigger>
        <AgentTraceSwap value={outcome}>{title}</AgentTraceSwap>
      </AgentTraceTrigger>
      {cards}
      <AgentTraceContent>
        <div className="flex min-w-0 flex-col gap-2.5">{children}</div>
      </AgentTraceContent>
    </AgentTrace>
  );
}
