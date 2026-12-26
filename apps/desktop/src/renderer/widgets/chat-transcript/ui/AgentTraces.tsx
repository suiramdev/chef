import { effortLabels } from "@chef/client-runtime/agent-models";
import {
  agentTrace,
  formatDuration,
  type AgentTraceView,
  kindOf,
  type TraceKind,
  type TraceStep,
} from "@chef/client-runtime/agent-trace";
import { cookingPhrase } from "@chef/client-runtime/cooking-phrases";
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
import {
  AgentTrace,
  AgentTraceContent,
  AgentTraceDetail,
  AgentTraceDetails,
  AgentTraceField,
  AgentTraceKinds,
  AgentTraceLive,
  AgentTraceOutcome,
  AgentTraceOutput,
  AgentTraceStatus,
  AgentTraceStep,
  AgentTraceSteps,
  AgentTraceSwap,
  AgentTraceThought,
  AgentTraceTrigger,
} from "@chef/ui/components/agent-trace";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconBrowse } from "@pixilui/icons/react/browse";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconDashboard } from "@pixilui/icons/react/dashboard";
import { IconDeploy } from "@pixilui/icons/react/deploy";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconDone } from "@pixilui/icons/react/done";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFileEdit } from "@pixilui/icons/react/file-edit";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconGauge } from "@pixilui/icons/react/gauge";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconNote } from "@pixilui/icons/react/note";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconReasoning } from "@pixilui/icons/react/reasoning";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconSendTo } from "@pixilui/icons/react/send-to";
import { IconSteerAgent } from "@pixilui/icons/react/steer-agent";
import { IconStopCircle } from "@pixilui/icons/react/stop-circle";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { IconTool } from "@pixilui/icons/react/tool";
import { IconUsers } from "@pixilui/icons/react/users";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Match } from "effect";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { StartedMissionRow } from "../../../entities/mission";
import { useDesktopState } from "../../../shared/api";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import { useRevealedText } from "../model/use-revealed-text";
import { AgentLearnedRow } from "./AgentLearnedRow";
import { AgentLink, AgentMessageRow } from "./AgentMessageRow";
import { ToolCards } from "./ToolCards";
import { textInsets, type TranscriptIndent } from "./TranscriptRow";

type Bots = ReadonlyArray<Pick<Bot, "id" | "avatar">>;

export type AgentIdentity = { readonly name: string; readonly avatar: AgentAvatarId };

type Identify = (agent: AgentReference) => AgentIdentity;

const isActive = (status: ThreadStatus) =>
  ["preparing", "running", "awaiting-approval"].includes(status);

// SAFETY: the default agent is named Chef everywhere, so the status line and the conversations agree with the rest of the thread.
export function agentIdentity(agent: AgentReference, chefLabel: string, bots: Bots): AgentIdentity {
  return agent.botId === null
    ? { name: chefLabel, avatar: piAvatar }
    : { name: agent.name, avatar: botAvatarById(bots, agent.botId) };
}

function useIdentify(agentLabel: string, bots: Bots): Identify {
  return useCallback((agent) => agentIdentity(agent, agentLabel, bots), [agentLabel, bots]);
}

export function AgentName({ agent }: { agent: AgentIdentity }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <AgentAvatar avatar={agent.avatar} className="size-3.5 shrink-0 self-center" />
      {agent.name}
    </span>
  );
}

const working = <Spinner aria-hidden="true" role={undefined} className="size-3" />;
const waiting = <IconProgress aria-hidden="true" className="size-3.5" />;
const stopped = <IconWarning aria-hidden="true" className="size-3.5" />;

// SAFETY: work handed to another agent uses one set of words everywhere: "In progress" with a spinner or "Waiting" with a dotted circle while it runs, then how it ended.
export type WorkState = ThreadStatus;

const workStatuses: Record<WorkState, { label: string; tone: string; icon: ReactNode }> = {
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

export const workStatusLabel = (status: WorkState) => workStatuses[status].label;

export function WorkStatus({ status }: { status: WorkState }) {
  const { label, tone, icon } = workStatuses[status];

  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 text-xs ${tone}`}>
      {icon}
      {label}
    </span>
  );
}

// SAFETY: hand-off rows and Activity open the side panel through this; it takes the id of the item to show, or nothing for the whole list.
export const ActivityLinkContext = createContext<(itemId?: string) => void>(() => undefined);

// SAFETY: the live clock is its own leaf, so its one-second tick re-renders only the clock, never the opened steps.
function LiveClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(tick);
  }, []);

  return (
    <AgentTraceDetail aria-hidden="true">
      {formatDuration(Math.max(0, (now - startedAt) / 1000))}
    </AgentTraceDetail>
  );
}

function ThinkingPreview({ text }: { text: string }) {
  const shown = useRevealedText(text, true);
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [node, measure] = useState<HTMLParagraphElement | null>(null);

  useEffect(() => {
    if (!node) return;
    const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
    const observer = new ResizeObserver(() =>
      setOverflowing(node.scrollHeight > lineHeight * 2 + 1),
    );

    observer.observe(node);

    return () => observer.disconnect();
  }, [node]);

  const toggle = () => setOpen((value) => !value);

  return (
    <div data-slot="thinking-preview" className="flex items-stretch gap-x-2.5">
      <span aria-hidden="true" className="flex w-5 shrink-0 justify-center">
        <span className="w-px bg-border" />
      </span>
      <div
        aria-hidden="true"
        data-open={open || undefined}
        data-instant={instant || undefined}
        className={
          "min-w-0 flex-1 self-start overflow-hidden [height:calc-size(auto,min(size,2.5rem))] data-open:h-auto motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out-strong data-instant:transition-none" +
          (overflowing && !open ? " mask-b-from-50%" : "")
        }
        onClick={() => {
          if (!overflowing || getSelection()?.toString()) return;
          setInstant(false);
          toggle();
        }}
      >
        <p
          ref={measure}
          className="text-sm leading-5 whitespace-pre-wrap text-muted-foreground italic wrap-anywhere"
        >
          {shown}
        </p>
      </div>
      {overflowing || open ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="shrink-0"
          aria-expanded={open}
          aria-label={open ? "Collapse thinking" : "Expand thinking"}
          onPointerDown={() => setInstant(false)}
          onKeyDown={() => setInstant(true)}
          onClick={toggle}
        >
          <IconDisclosure aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

const kindIcons: Record<TraceKind, ReactNode> = {
  thought: <IconReasoning />,
  narration: <IconNote />,
  effort: <IconGauge />,
  sent: <IconChat />,
  steered: <IconSteerAgent />,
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

const kindNames: Record<TraceKind, string> = {
  thought: "thinking",
  narration: "notes",
  effort: "effort changes",
  sent: "messages to you",
  steered: "your steering",
  mission: "started missions",
  learned: "things learned",
  notice: "notes",
  stopped: "stopped messages",
  command: "commands",
  read: "file reads",
  edit: "file edits",
  write: "new files",
  search: "searches",
  list: "file listings",
  web: "web requests",
  plan: "plan updates",
  skill: "skills",
  agent: "questions to agents",
  message: "messages to agents",
  interface: "interfaces",
  delegate: "delegations",
  subagent: "sub-agents",
  tool: "tool calls",
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const stepIcon = (step: TraceStep) =>
  step.status === "waiting" ? <IconGuardrail /> : kindIcons[kindOf(step)];

const shownKinds = 5;

function TraceKinds({ kinds }: { kinds: ReadonlyArray<TraceKind> }) {
  const shown = kinds.length > shownKinds ? kinds.slice(0, shownKinds - 1) : kinds;
  const hidden = kinds.slice(shown.length);

  return kinds.length > 0 ? (
    <AgentTraceKinds
      role="img"
      aria-label={`Actions: ${kinds.map((kind) => kindNames[kind]).join(", ")}`}
    >
      {shown.map((kind) => (
        <span key={kind}>{kindIcons[kind]}</span>
      ))}
      {hidden.length > 0 ? (
        <span
          title={hidden.map((kind) => kindNames[kind]).join(", ")}
          className="text-xs tabular-nums"
        >{`+${hidden.length}`}</span>
      ) : null}
    </AgentTraceKinds>
  ) : null;
}

const elapsed = (duration: number) =>
  duration < 60 ? `${(Math.floor(duration * 10) / 10).toFixed(1)}s` : formatDuration(duration);

function LiveElapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 100);

    return () => clearInterval(tick);
  }, []);

  return (
    <AgentTraceDetail aria-hidden="true">
      {elapsed(Math.max(0, (now - startedAt) / 1000))}
    </AgentTraceDetail>
  );
}

function stepMeta(step: TraceStep): ReactNode {
  if (step.kind === "tool") return toolMeta(step);
  if (step.kind !== "entry" || step.entry.kind !== "delegation") return undefined;
  const delegation = step.entry;

  return isActive(delegation.status)
    ? delegationStep(delegation)
    : (delegationTook(delegation) ?? workStatusLabel(delegation.status));
}

function toolMeta(step: Extract<TraceStep, { kind: "tool" }>): ReactNode {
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
    <span className="inline-flex flex-wrap items-baseline gap-x-2">
      {bot ? (
        <AgentLink agent={{ botId: bot.id, name: bot.name }} bots={bots} />
      ) : (
        (tool.recipient ?? "Unknown")
      )}
      {tool.ask ? (
        <span className="text-xs text-muted-foreground">Asked for an answer.</span>
      ) : null}
    </span>
  );
}

function FoldedEntryDetails({ entry }: { entry: FoldedEntry }) {
  const openActivity = useContext(ActivityLinkContext);
  const { view } = useDesktopState();
  const bots = view.status === "ready" ? view.snapshot.bots : [];

  return Match.value(entry).pipe(
    Match.discriminatorsExhaustive("kind")({
      delegation: (delegation) => (
        <div className="space-y-2">
          <DelegatedRunSteps delegation={delegation} />
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => openActivity(delegation.id)}
          >
            Open in Activity
            <IconArrowRight aria-hidden="true" data-icon="inline-end" />
          </Button>
        </div>
      ),
      "started-mission": (started) => <HandOffRow item={{ kind: "mission", entry: started }} />,
      "agent-message": (sent) => <AgentMessageRow entry={sent} bots={bots} />,
      "agent-learned": (learned) => <AgentLearnedRow entry={learned} />,
      notice: (notice) => <AgentTraceThought>{notice.text}</AgentTraceThought>,
    }),
  );
}

function StepDetails({ step }: { step: TraceStep }) {
  return Match.value(step).pipe(
    Match.discriminatorsExhaustive("kind")({
      thought: (thought) => (
        <AgentTraceThought>{thought.text.trim() || "No thought text was kept."}</AgentTraceThought>
      ),
      narration: (narration) => (
        <div className="min-w-0 text-muted-foreground">
          <ResponseMarkdown text={narration.text} streaming={false} animated={false} />
        </div>
      ),
      effort: ({ change }) => (
        <AgentTraceDetails>
          <AgentTraceField label="New level">{effortLabels[change.effort]}</AgentTraceField>
          <AgentTraceField label="Previous level">
            {change.previous === null ? "None" : effortLabels[change.previous]}
          </AgentTraceField>
          <AgentTraceField label="Why">{effortStepText(change)}</AgentTraceField>
        </AgentTraceDetails>
      ),
      entry: ({ entry }) => <FoldedEntryDetails entry={entry} />,
      steered: (steered) => (
        <AgentTraceDetails>
          <AgentTraceField label="From">You</AgentTraceField>
          <AgentTraceField label="Message">
            <span className="whitespace-pre-wrap">{steered.text}</span>
          </AgentTraceField>
        </AgentTraceDetails>
      ),
      sent: (sent) => (
        <AgentTraceDetails>
          <AgentTraceField label="To">You</AgentTraceField>
          <AgentTraceField label="Message">
            <span className="whitespace-pre-wrap">{sent.text}</span>
          </AgentTraceField>
        </AgentTraceDetails>
      ),
      tool: (tool) =>
        tool.tool === "message" ? (
          <AgentTraceDetails>
            <AgentTraceField label="To">
              <MessageRecipient tool={tool} />
            </AgentTraceField>
            <AgentTraceField label="Message">
              <span className="whitespace-pre-wrap">{tool.message ?? ""}</span>
            </AgentTraceField>
            {tool.output ? (
              <AgentTraceField label={tool.status === "failed" ? "Error" : "Result"}>
                <AgentTraceOutput>{tool.output}</AgentTraceOutput>
              </AgentTraceField>
            ) : null}
          </AgentTraceDetails>
        ) : tool.tool === "command" && tool.command ? (
          <AgentTraceDetails>
            <AgentTraceField label="Command">
              <AgentTraceOutput>{tool.command}</AgentTraceOutput>
            </AgentTraceField>
            <AgentTraceField label="Output">
              <AgentTraceOutput>{toolOutput(tool)}</AgentTraceOutput>
            </AgentTraceField>
          </AgentTraceDetails>
        ) : (
          <AgentTraceDetails>
            <AgentTraceField label="Tool">
              <span className="font-mono text-xs">{tool.toolName}</span>
            </AgentTraceField>
            <AgentTraceField label="Input">
              <AgentTraceOutput>{tool.input ?? "(No input)"}</AgentTraceOutput>
            </AgentTraceField>
            <AgentTraceField label="Output">
              <AgentTraceOutput>{toolOutput(tool)}</AgentTraceOutput>
            </AgentTraceField>
          </AgentTraceDetails>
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
    <AgentTraceStep
      icon={stepIcon(step)}
      status={step.status}
      title={step.title}
      summary={summary ?? undefined}
      meta={stepMeta(step)}
      collapsible
    >
      <StepDetails step={step} />
    </AgentTraceStep>
  );
}

function CurrentStep({ step, live }: { step: TraceStep; live: boolean }) {
  return (
    <AgentTraceStep
      icon={stepIcon(step)}
      status={live ? (step.status === "complete" ? "active" : step.status) : "complete"}
      title={step.title}
      summary={step.kind === "thought" ? undefined : (step.summary ?? undefined)}
      meta={stepMeta(step)}
    />
  );
}

const cutShort = {
  failed: { tone: "failed", Icon: IconWarning, verb: "Failed" },
  interrupted: { tone: "stopped", Icon: IconWarning, verb: "Interrupted" },
  stopped: { tone: "stopped", Icon: IconStopCircle, verb: "Stopped" },
} as const;

function FinishedLabel({ view }: { view: AgentTraceView }) {
  const took = formatDuration(
    view.endedAt === null ? 0 : Math.max(0, (view.endedAt - view.startedAt) / 1000),
  );

  return Match.value(view.outcome).pipe(
    Match.whenOr("failed", "interrupted", "stopped", (outcome) => {
      const { tone, Icon, verb } = cutShort[outcome];

      return (
        <AgentTraceOutcome
          tone={tone}
          icon={<Icon aria-hidden="true" />}
        >{`${verb} after ${took}`}</AgentTraceOutcome>
      );
    }),
    Match.orElse(() => <span>{`Worked for ${took}`}</span>),
  );
}

function LiveStatus({ view, agent }: { view: AgentTraceView; agent: AgentIdentity }) {
  return (
    <>
      <AgentTraceStatus>
        {view.outcome === "waiting" ? (
          <AgentTraceOutcome tone="waiting" icon={<IconGuardrail aria-hidden="true" />}>
            Waiting for your approval
          </AgentTraceOutcome>
        ) : (
          <>
            <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
            <span
              key={view.steps.length}
              aria-hidden="true"
              className="inline-flex text-foreground transition duration-200 ease-out-strong starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity"
            >
              {cookingPhrase(view.steps.length)}
            </span>
            <span className="sr-only">
              {`${agent.name} working${view.current ? `: ${view.current.title}` : ""}`}
            </span>
          </>
        )}
      </AgentTraceStatus>
      <LiveElapsed startedAt={view.startedAt} />
    </>
  );
}

export const PrimaryRunTrace = memo(function PrimaryRunTrace({
  activity,
  missionId,
  agentLabel,
  bots,
  indent,
}: {
  activity: PrimaryActivity;
  missionId: string | null;
  agentLabel: string;
  bots: Bots;
  indent: TranscriptIndent;
}) {
  const identify = useIdentify(agentLabel, bots);
  const agent = identify(activity.agent ?? { botId: null, name: agentLabel });
  const view = useMemo(() => agentTrace(activity), [activity]);
  const active = view.outcome === "working" || view.outcome === "waiting";
  const [open, setOpen] = useState(false);
  const [held, hold] = useState({ current: view.current, thinking: view.thinking });

  if (view.current && (view.current !== held.current || view.thinking !== held.thinking))
    hold({ current: view.current, thinking: view.thinking });

  const steps = active ? view.steps.filter((step) => step.id !== view.current?.id) : view.steps;

  return (
    <section
      data-slot="run-trace"
      data-indent={indent}
      aria-label={activity.agent ? `${agent.name} activity` : "Agent activity"}
      aria-busy={active}
      className={`offscreen-entry min-w-0 ${textInsets[indent]}`}
    >
      <div data-slot={active ? "agent-trace-live" : undefined} className="min-w-0">
        <AgentTrace open={open} onOpenChange={setOpen}>
          <AgentTraceTrigger>
            <AgentTraceSwap value={view.outcome}>
              {active ? <LiveStatus view={view} agent={agent} /> : <FinishedLabel view={view} />}
              <TraceKinds kinds={view.kinds} />
            </AgentTraceSwap>
          </AgentTraceTrigger>
          {steps.length > 0 && (
            <AgentTraceContent>
              <AgentTraceSteps>
                {steps.map((step) => (
                  <TraceStepItem key={step.id} step={step} />
                ))}
              </AgentTraceSteps>
            </AgentTraceContent>
          )}
          {held.current && (
            <AgentTraceLive open={active} stepKey={held.current.id}>
              <AgentTraceSteps>
                <CurrentStep step={held.current} live={active} />
              </AgentTraceSteps>
              {held.thinking && <ThinkingPreview text={held.thinking} />}
            </AgentTraceLive>
          )}
        </AgentTrace>
        <ToolCards steps={view.steps} missionId={missionId} />
      </div>
    </section>
  );
});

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
    <button
      type="button"
      onClick={() => openActivity(delegation.id)}
      className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <IconAgentTeam aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{delegation.mission}</span>
      {delegation.subagent && <DelegationProgress delegation={delegation} />}
      <WorkStatus status={delegation.status} />
    </button>
  );
}

// SAFETY: hand-offs show one line each, on the answer's indent, under a line that folds them and links to Activity, where each one is followed in full.
export function HandOffs({ items }: { items: ReadonlyArray<HandOffItem> }) {
  const openActivity = useContext(ActivityLinkContext);
  const [open, setOpen] = useState(true);
  const summary = `Started ${handOffSummary(items)}`;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={<section aria-label={summary} data-slot="hand-offs" />}
      className="min-w-0 text-sm"
    >
      <div className="flex min-w-0 items-center gap-3 text-xs text-muted-foreground">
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
        <Button type="button" variant="link" size="xs" onClick={() => openActivity()}>
          Open Activity
          <IconArrowRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      </div>
      <CollapsibleContent>
        <ul className="mt-2 space-y-1">
          {items.map((item) => (
            <li key={handOffId(item)}>
              <HandOffRow item={item} />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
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

    return took ? (
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{took}</span>
    ) : null;
  }

  return (
    <span className="flex max-w-48 min-w-0 shrink items-center gap-1.5 text-xs text-muted-foreground">
      <span className="min-w-0 truncate">{delegationStep(delegation)}</span>
      <LiveClock startedAt={Date.parse(delegation.startedAt)} />
    </span>
  );
}

function RunFailure({ delegation, label }: { delegation: Delegation; label: string }) {
  if (!delegation.statusMessage) return null;

  if (delegation.status !== "failed" && delegation.status !== "interrupted")
    return <p className="text-sm break-words text-muted-foreground">{delegation.statusMessage}</p>;

  return (
    <details>
      <summary className="cursor-pointer text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
        Error details
      </summary>
      <div className="mt-2 overflow-hidden rounded-md border border-border bg-muted">
        <ScrollArea
          className="flex max-h-40 flex-col"
          viewportProps={{ role: "region", "aria-label": label }}
        >
          <pre className="p-2 font-mono text-xs leading-5 whitespace-pre-wrap break-words">
            {delegation.statusMessage}
          </pre>
        </ScrollArea>
      </div>
    </details>
  );
}

export function DelegatedRunSteps({ delegation }: { delegation: Delegation }) {
  const active = isActive(delegation.status);
  const latest = delegation.latestTool;
  const took = delegationTook(delegation);

  return (
    <div className="space-y-3">
      <AgentTraceSteps>
        <AgentTraceStep
          icon={<IconAgentTeam />}
          title={delegation.subagent ? "Task" : "Mission"}
          meta={active ? undefined : (took ?? undefined)}
        >
          <AgentTraceThought>{delegation.mission}</AgentTraceThought>
          <p className="text-xs text-muted-foreground">{`Tools: ${delegation.tools.join(", ")}`}</p>
        </AgentTraceStep>
        {delegation.efforts.map((change, index) => (
          <AgentTraceStep key={`effort-${index}`} icon={<IconGauge />} title="Effort">
            <AgentTraceThought>{effortStepText(change)}</AgentTraceThought>
          </AgentTraceStep>
        ))}
        {latest && (
          <AgentTraceStep
            icon={<IconTool />}
            status={
              latest.status === "failed"
                ? "failed"
                : active && latest.status !== "completed"
                  ? "active"
                  : "complete"
            }
            title={
              active && latest.status !== "completed"
                ? `Using ${latest.toolName}`
                : `Used ${latest.toolName}`
            }
            meta={plural(delegation.toolCalls, "tool call", "tool calls")}
          />
        )}
        {active && delegation.thinking && (
          <AgentTraceStep icon={<IconReasoning />} status="active" title="Thinking" />
        )}
        {delegation.text && (
          <AgentTraceStep
            icon={<IconNote />}
            status={active ? "active" : "complete"}
            title={active ? "Answering" : "Answer"}
          >
            <ResponseMarkdown text={delegation.text} streaming={active} />
          </AgentTraceStep>
        )}
      </AgentTraceSteps>
      <RunFailure
        delegation={delegation}
        label={delegation.subagent ? "Sub-agent error details" : "Delegated mission error details"}
      />
    </div>
  );
}
