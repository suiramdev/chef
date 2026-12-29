import { effortLabels } from "@chef/client-runtime/agent-models";
import {
  agentTrace,
  formatDuration,
  type AgentTraceView,
  kindOf,
  type TraceBlock,
  traceBlocks,
  type TraceStep,
} from "@chef/client-runtime/agent-trace";
import { effortStepText } from "@chef/client-runtime/effort-step";
import type {
  Delegation,
  FoldedEntry,
  PrimaryActivity,
  StartedMission,
} from "@chef/client-runtime/thread-projection";
import {
  type AgentAvatarId,
  type AgentReference,
  type Bot,
  type ThreadStatus,
  piAvatar,
} from "@chef/domain";
import { AgentTraceSteps } from "@chef/ui/components/agent-trace";
import { Match } from "effect";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { StartedMissionRow } from "../../../entities/mission";
import { useDesktopState } from "../../../shared/api";
import { botAvatarById } from "../../../shared/ui/agent-avatar";
import { useRevealedText } from "../model/use-revealed-text";
import { AgentLearnedRow } from "./AgentLearnedRow";
import { AgentLink, AgentMessageRow } from "./AgentMessageRow";
import {
  AgentNameView,
  CommandDetailsView,
  DelegationDetailsView,
  EarlierStepsView,
  EffortDetailsView,
  FinishedLabelView,
  MessageDetailsView,
  MessageRecipientView,
  NarrationView,
  SecondsView,
  StepGroupView,
  ThinkingBubbleView,
  ThinkingLabelView,
  ThoughtView,
  ToolDetailsView,
  TraceStepView,
  WaitingLabelView,
} from "./AgentTracesView";
import {
  ClockView,
  DelegatedAnswerStepView,
  DelegatedEffortStepView,
  DelegatedRunStepsView,
  DelegatedTaskStepView,
  DelegatedThinkingStepView,
  DelegatedToolStepView,
  DelegationProgressView,
  DelegationRowView,
  DelegationTookView,
  HandOffItemView,
  HandOffsView,
  RunFailureView,
  workStatusLabel,
  WorkStatusView,
} from "./HandOffsView";
import { ToolCards } from "./ToolCards";

type Bots = ReadonlyArray<Pick<Bot, "id" | "avatar">>;

export type AgentIdentity = { readonly name: string; readonly avatar: AgentAvatarId };

const isActive = (status: ThreadStatus) =>
  ["preparing", "running", "awaiting-approval"].includes(status);

// SAFETY: the default agent is named Chef everywhere, so the status line and the conversations agree with the rest of the thread.
export function agentIdentity(agent: AgentReference, chefLabel: string, bots: Bots): AgentIdentity {
  return agent.botId === null
    ? { name: chefLabel, avatar: piAvatar }
    : { name: agent.name, avatar: botAvatarById(bots, agent.botId) };
}

export function AgentName({ agent }: { agent: AgentIdentity }) {
  return <AgentNameView name={agent.name} avatar={agent.avatar} />;
}

// SAFETY: work handed to another agent uses one set of words everywhere: "In progress" with a spinner or "Waiting" with a dotted circle while it runs, then how it ended.
export type WorkState = ThreadStatus;

export function WorkStatus({ status }: { status: WorkState }) {
  return <WorkStatusView status={status} />;
}

// SAFETY: hand-off rows and Activity open the side panel through this; it takes the id of the item to show, or nothing for the whole list.
export const ActivityLinkContext = createContext<(itemId?: string) => void>(() => undefined);

function useSecondsSince(startedAt: number) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(tick);
  }, []);

  return Math.max(0, (now - startedAt) / 1000);
}

// SAFETY: the live clock is its own leaf, so its one-second tick re-renders only the clock, never the opened steps.
function LiveClock({ startedAt }: { startedAt: number }) {
  return <ClockView time={formatDuration(useSecondsSince(startedAt))} />;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function stepMeta(step: TraceStep): string | undefined {
  if (step.kind === "tool") return toolMeta(step);
  if (step.kind !== "entry" || step.entry.kind !== "delegation") return undefined;
  const delegation = step.entry;

  return isActive(delegation.status)
    ? delegationStep(delegation)
    : (delegationTook(delegation) ?? workStatusLabel(delegation.status));
}

function toolMeta(step: Extract<TraceStep, { kind: "tool" }>): string | undefined {
  if (step.status === "failed") return "Failed";

  return step.note ?? undefined;
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function toolOutput(step: Extract<TraceStep, { kind: "tool" }>): string {
  if (step.output) return step.output;
  if (step.status === "complete") return `(${capitalized(step.toolName)} completed with no output)`;
  if (step.status === "failed") return `(${capitalized(step.toolName)} failed with no output)`;

  return step.note ?? "No output yet";
}

function MessageRecipient({ tool }: { tool: Extract<TraceStep, { kind: "tool" }> }) {
  const { view } = useDesktopState();
  const bots = view.status === "ready" ? view.snapshot.bots : [];
  const bot =
    tool.toolName.toLowerCase() === "message_agent"
      ? bots.find((candidate) => candidate.name === tool.recipient)
      : undefined;

  return (
    <MessageRecipientView ask={tool.ask}>
      {bot ? (
        <AgentLink agent={{ botId: bot.id, name: bot.name }} bots={bots} />
      ) : (
        (tool.recipient ?? "Unknown")
      )}
    </MessageRecipientView>
  );
}

function FoldedEntryDetails({ entry }: { entry: FoldedEntry }) {
  const openActivity = useContext(ActivityLinkContext);
  const { view } = useDesktopState();
  const bots = view.status === "ready" ? view.snapshot.bots : [];

  return Match.value(entry).pipe(
    Match.discriminatorsExhaustive("kind")({
      delegation: (delegation) => (
        <DelegationDetailsView onOpenActivity={() => openActivity(delegation.id)}>
          <DelegatedRunSteps delegation={delegation} />
        </DelegationDetailsView>
      ),
      "started-mission": (started) => <HandOffRow item={{ kind: "mission", entry: started }} />,
      "agent-message": (sent) => <AgentMessageRow entry={sent} bots={bots} />,
      "agent-learned": (learned) => <AgentLearnedRow entry={learned} />,
      notice: (notice) => <ThoughtView text={notice.text} />,
    }),
  );
}

function StepDetails({ step }: { step: TraceStep }) {
  return Match.value(step).pipe(
    Match.discriminatorsExhaustive("kind")({
      thought: (thought) => (
        <ThoughtView text={thought.text.trim() || "No thought text was kept."} />
      ),
      narration: (narration) => <NarrationView text={narration.text} />,
      effort: ({ change }) => (
        <EffortDetailsView
          level={effortLabels[change.effort]}
          previous={change.previous === null ? "None" : effortLabels[change.previous]}
          reason={effortStepText(change)}
        />
      ),
      entry: ({ entry }) => <FoldedEntryDetails entry={entry} />,
      tool: (tool) =>
        tool.tool === "message" ? (
          <MessageDetailsView
            recipient={<MessageRecipient tool={tool} />}
            message={tool.message ?? ""}
            result={tool.output}
            failed={tool.status === "failed"}
          />
        ) : tool.tool === "command" && tool.command ? (
          <CommandDetailsView command={tool.command} output={toolOutput(tool)} />
        ) : (
          <ToolDetailsView
            toolName={tool.toolName}
            input={tool.input ?? "(No input)"}
            output={toolOutput(tool)}
          />
        ),
    }),
  );
}

function useStepSummary(step: TraceStep): string | null {
  const { view } = useDesktopState();

  if (step.kind !== "entry" || step.entry.kind !== "started-mission" || view.status !== "ready")
    return step.summary;

  const missionId = step.entry.missionId;

  return view.snapshot.missions.find((mission) => mission.id === missionId)?.name ?? null;
}

function TraceStepItem({ step }: { step: TraceStep }) {
  const summary = useStepSummary(step);

  return (
    <TraceStepView
      kind={kindOf(step)}
      status={step.status}
      title={step.title}
      summary={summary ?? undefined}
      meta={stepMeta(step)}
    >
      <StepDetails step={step} />
    </TraceStepView>
  );
}

function FinishedLabel({ view }: { view: AgentTraceView }) {
  const took = formatDuration(
    view.endedAt === null ? 0 : Math.max(0, (view.endedAt - view.startedAt) / 1000),
  );

  return (
    <FinishedLabelView
      outcome={Match.value(view.outcome).pipe(
        Match.whenOr("failed", "interrupted", "stopped", (outcome) => outcome),
        Match.orElse(() => "completed" as const),
      )}
      took={took}
    />
  );
}

function LiveLabel({ view }: { view: AgentTraceView }) {
  return view.outcome === "waiting" ? (
    <WaitingLabelView />
  ) : (
    <ThinkingLabelView seconds={<LiveSeconds startedAt={view.startedAt} />} />
  );
}

function LiveSeconds({ startedAt }: { startedAt: number }) {
  const seconds = Math.floor(useSecondsSince(startedAt));

  return <SecondsView time={seconds === 0 ? "0s" : formatDuration(seconds)} />;
}

function ThoughtText({ text, live }: { text: string; live: boolean }) {
  return <ThoughtView text={useRevealedText(text.trim(), live)} />;
}

const stepRows = (steps: ReadonlyArray<TraceStep>) => (
  <AgentTraceSteps>
    {steps.map((step) => (
      <TraceStepItem key={step.id} step={step} />
    ))}
  </AgentTraceSteps>
);

function ThinkingBlock({ block }: { block: TraceBlock }) {
  if (block.kind === "tools")
    return (
      <StepGroupView
        kind={block.current ? kindOf(block.current) : "plan"}
        waiting={block.current?.status === "waiting"}
        title={block.current?.title ?? block.label}
        summary={block.current?.summary ?? undefined}
        failed={block.failed}
        live={block.current?.status === "active"}
      >
        {stepRows(block.steps)}
      </StepGroupView>
    );

  const { step } = block;

  if (step.kind === "thought" && step.text.trim())
    return <ThoughtText text={step.text} live={step.status === "active"} />;

  return step.kind === "narration" ? <StepDetails step={step} /> : stepRows([step]);
}

const shownBlocks = 4;

function ThinkingSteps({ steps }: { steps: ReadonlyArray<TraceStep> }) {
  const [all, setAll] = useState(false);
  const blocks = traceBlocks(steps);
  const earlier = all ? 0 : Math.max(0, blocks.length - shownBlocks);

  return (
    <>
      {earlier > 0 && (
        <EarlierStepsView
          label={plural(earlier, "earlier step", "earlier steps")}
          onShow={() => setAll(true)}
        />
      )}
      {blocks.slice(earlier).map((block) => (
        <ThinkingBlock key={`${block.kind}:${block.id}`} block={block} />
      ))}
    </>
  );
}

export type FollowedThinking = { current: string | null };

export function ThinkingBubble({
  activity,
  missionId,
  agentName,
  named,
  followed,
  children,
}: {
  activity: PrimaryActivity;
  missionId: string | null;
  agentName: string;
  named: boolean;
  followed: FollowedThinking;
  children?: ReactNode;
}) {
  const view = useMemo(() => agentTrace(activity), [activity]);
  const active = view.outcome === "working" || view.outcome === "waiting";
  const [open, setOpen] = useState(() => followed.current === activity.turn);

  const toggle = (next: boolean) => {
    if (active) followed.current = next ? activity.turn : null;
    setOpen(next);
  };

  return (
    <ThinkingBubbleView
      open={open}
      onOpenChange={toggle}
      label={named ? `${agentName} activity` : "Agent activity"}
      outcome={view.outcome}
      title={active ? <LiveLabel view={view} /> : <FinishedLabel view={view} />}
      cards={<ToolCards steps={view.steps} missionId={missionId} />}
      steps={<ThinkingSteps steps={view.steps} />}
      hasSteps={view.steps.length > 0}
      working={`${agentName} is working${view.current ? `: ${view.current.title}` : ""}`}
    >
      {children}
    </ThinkingBubbleView>
  );
}

export type HandOffItem =
  | { kind: "delegation"; delegation: Delegation }
  | { kind: "mission"; entry: StartedMission };

const handOffId = (item: HandOffItem) =>
  item.kind === "delegation" ? item.delegation.id : item.entry.id;

function handOffSummary(items: ReadonlyArray<HandOffItem>): string {
  const count = (kind: HandOffItem["kind"]) => items.filter((item) => item.kind === kind).length;
  const subagents = items.filter(
    (item) => item.kind === "delegation" && item.delegation.subagent,
  ).length;

  const delegations = count("delegation") - subagents;
  const missions = count("mission");

  return [
    subagents > 0 && plural(subagents, "sub-agent", "sub-agents"),
    delegations > 0 && plural(delegations, "delegated mission", "delegated missions"),
    missions > 0 && plural(missions, "started mission", "started missions"),
  ]
    .filter(Boolean)
    .join(" and ");
}

function HandOffRow({ item }: { item: HandOffItem }) {
  const openActivity = useContext(ActivityLinkContext);
  const { view } = useDesktopState();

  if (item.kind === "mission") {
    const started =
      view.status === "ready"
        ? view.snapshot.missions.find((mission) => mission.id === item.entry.missionId)
        : undefined;

    const working =
      view.status === "ready" &&
      view.snapshot.activity.some((entry) => entry.missionId === item.entry.missionId);

    const owner =
      started && started.ownerBotId !== null && view.status === "ready"
        ? view.snapshot.bots.find((bot) => bot.id === started.ownerBotId)
        : undefined;

    return <StartedMissionRow mission={started} owner={owner} working={working} />;
  }

  const { delegation } = item;

  return (
    <DelegationRowView
      mission={delegation.mission}
      status={delegation.status}
      progress={delegation.subagent ? <DelegationProgress delegation={delegation} /> : undefined}
      onOpen={() => openActivity(delegation.id)}
    />
  );
}

// SAFETY: hand-offs show one line each, on the answer's indent, under a line that folds them and links to Activity, where each one is followed in full.
export function HandOffs({ items }: { items: ReadonlyArray<HandOffItem> }) {
  const openActivity = useContext(ActivityLinkContext);

  return (
    <HandOffsView
      summary={`Started ${handOffSummary(items)}`}
      onOpenActivity={() => openActivity()}
    >
      {items.map((item) => (
        <HandOffItemView key={handOffId(item)}>
          <HandOffRow item={item} />
        </HandOffItemView>
      ))}
    </HandOffsView>
  );
}

const tokenCount = new Intl.NumberFormat(undefined, { notation: "compact" });

export function delegationStep(delegation: Delegation): string {
  const latest = delegation.latestTool;

  if (delegation.thinking) return "Thinking";
  if (latest && latest.status !== "completed" && latest.status !== "failed")
    return `Using ${latest.toolName}`;

  if (delegation.text) return "Answering";

  return latest ? "Working" : "Starting";
}

function delegationTook(delegation: Delegation): string | null {
  const took =
    delegation.endedAt === null
      ? null
      : formatDuration(
          Math.max(0, (Date.parse(delegation.endedAt) - Date.parse(delegation.startedAt)) / 1000),
        );

  return (
    [took, delegation.tokens === null ? null : `${tokenCount.format(delegation.tokens)} tokens`]
      .filter(Boolean)
      .join(" · ") || null
  );
}

function DelegationProgress({ delegation }: { delegation: Delegation }) {
  if (!isActive(delegation.status)) {
    const took = delegationTook(delegation);

    return took ? <DelegationTookView took={took} /> : null;
  }

  return (
    <DelegationProgressView
      step={delegationStep(delegation)}
      clock={<LiveClock startedAt={Date.parse(delegation.startedAt)} />}
    />
  );
}

function RunFailure({ delegation, label }: { delegation: Delegation; label: string }) {
  if (!delegation.statusMessage) return null;

  return (
    <RunFailureView
      message={delegation.statusMessage}
      label={label}
      failed={delegation.status === "failed" || delegation.status === "interrupted"}
    />
  );
}

export function DelegatedRunSteps({ delegation }: { delegation: Delegation }) {
  const active = isActive(delegation.status);
  const latest = delegation.latestTool;
  const took = delegationTook(delegation);

  return (
    <DelegatedRunStepsView
      failure={
        <RunFailure
          delegation={delegation}
          label={
            delegation.subagent ? "Sub-agent error details" : "Delegated mission error details"
          }
        />
      }
    >
      <DelegatedTaskStepView
        title={delegation.subagent ? "Task" : "Mission"}
        took={active ? undefined : (took ?? undefined)}
        mission={delegation.mission}
        tools={delegation.tools.join(", ")}
      />
      {delegation.efforts.map((change, index) => (
        <DelegatedEffortStepView key={`effort-${index}`} text={effortStepText(change)} />
      ))}
      {latest && (
        <DelegatedToolStepView
          title={
            active && latest.status !== "completed"
              ? `Using ${latest.toolName}`
              : `Used ${latest.toolName}`
          }
          status={
            latest.status === "failed"
              ? "failed"
              : active && latest.status !== "completed"
                ? "active"
                : "complete"
          }
          calls={plural(delegation.toolCalls, "tool call", "tool calls")}
        />
      )}
      {active && delegation.thinking && <DelegatedThinkingStepView />}
      {delegation.text && <DelegatedAnswerStepView text={delegation.text} active={active} />}
    </DelegatedRunStepsView>
  );
}
