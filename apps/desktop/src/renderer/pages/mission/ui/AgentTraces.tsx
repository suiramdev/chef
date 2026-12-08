import { IconAgents } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgents";
import { IconArrowRight } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRight";
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText";
import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist";
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDotted } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDotted";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { IconFileEdit } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileEdit";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen";
import { IconForkCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconForkCode";
import { IconGauge } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGauge";
import { IconGlobe } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGlobe";
import { IconHammer } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconHammer";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconNoteText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNoteText";
import { IconPencilLine } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencilLine";
import { IconPeople } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPeople";
import { IconShieldCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShieldCheck";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { IconStopCircle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconStopCircle";
import { IconThinkingBubble } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconThinkingBubble";
import {
  type AgentAvatarId,
  type AgentReference,
  type Bot,
  type AgentConversationSummary,
  type ThreadStatus,
  piAvatar,
} from "@chef/domain";
import {
  AgentTrace,
  AgentTraceChip,
  AgentTraceChips,
  AgentTraceCode,
  AgentTraceCodes,
  AgentTraceContent,
  AgentTraceDetail,
  AgentTraceOutcome,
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
import { Link } from "@tanstack/react-router";
import { Match } from "effect";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { missionStatus, MissionStatusIcon } from "../../../entities/mission";
import { useDesktopState } from "../../../shared/api";
import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import {
  agentTrace,
  formatDuration,
  type AgentTraceView,
  type TraceStep,
  type TraceSummary,
  type TraceToolKind,
} from "../model/agent-trace";
import { effortStepText } from "../model/effort-step";
import type {
  Delegation,
  PrimaryActivity,
  StartedMission,
  StartedConversation,
} from "../model/thread-projection";
import { useRevealedText } from "../model/use-revealed-text";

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
const waiting = <IconCircleDotted aria-hidden="true" className="size-3.5" />;
const stopped = <IconExclamationTriangle aria-hidden="true" className="size-3.5" />;

// SAFETY: work handed to another agent uses one set of words everywhere: "In progress" with a spinner or "Waiting" with a dotted circle while it runs, then how it ended.
// SAFETY: "queued" is a conversation waiting its turn, told apart from one waiting for the user's approval.
export type WorkState = ThreadStatus | "queued";

const workStatuses: Record<WorkState, { label: string; tone: string; icon: ReactNode }> = {
  queued: { label: "Queued", tone: "text-muted-foreground", icon: waiting },
  preparing: { label: "In progress", tone: "text-primary", icon: working },
  running: { label: "In progress", tone: "text-primary", icon: working },
  "awaiting-approval": { label: "Waiting", tone: "text-muted-foreground", icon: waiting },
  completed: {
    label: "Completed",
    tone: "text-muted-foreground",
    icon: <IconCircleCheck aria-hidden="true" className="size-3.5" />,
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

// SAFETY: an agent conversation runs in a thread of its own; its rows switch the mission to that thread through this.
export const OpenConversationContext = createContext<(threadId: string) => void>(() => undefined);

// SAFETY: a conversation's status reads in the shared words: ready waits its turn.
export function conversationWorkStatus(
  conversation: Pick<AgentConversationSummary, "status">,
): WorkState {
  return Match.value(conversation.status).pipe(
    Match.when("ready", (): WorkState => "queued"),
    Match.when("running", (): WorkState => "running"),
    Match.when("awaiting-approval", (): WorkState => "awaiting-approval"),
    Match.when("done", (): WorkState => "completed"),
    Match.when("failed", (): WorkState => "failed"),
    Match.when("stopped", (): WorkState => "cancelled"),
    Match.exhaustive,
  );
}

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
          "min-w-0 flex-1 self-start overflow-hidden [height:calc-size(auto,min(size,2.5rem))] data-open:h-auto motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-out data-instant:transition-none" +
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
          <IconChevronDownSmall
            aria-hidden="true"
            data-open={open || undefined}
            className="motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out data-open:rotate-180"
          />
        </Button>
      ) : null}
    </div>
  );
}

// SAFETY: while the agent works, a viewport scrolled to its end follows the steps as they grow in; scrolling up stops following until the reader comes back to the end. The steps mount only while the trace is open, so the viewport and list arrive through callback refs.
function useFollowTail(active: boolean) {
  const [node, viewport] = useState<HTMLDivElement | null>(null);
  const [list, content] = useState<HTMLOListElement | null>(null);
  const following = useRef(true);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    if (!node || !list) return;

    let lastTop = node.scrollTop;

    // SAFETY: content growing under a followed viewport also fires scroll events away from the end, so only a scroll upward stops following; reaching the end resumes it.
    const onScroll = () => {
      if (node.scrollHeight - node.clientHeight - node.scrollTop <= 4) following.current = true;
      else if (node.scrollTop < lastTop - 1) following.current = false;

      lastTop = node.scrollTop;
    };

    const observer = new ResizeObserver(() => {
      setScrollable(node.scrollHeight - node.clientHeight > 1);

      if (active && following.current) {
        node.scrollTop = node.scrollHeight;
        lastTop = node.scrollTop;
      }
    });

    node.addEventListener("scroll", onScroll, { passive: true });
    observer.observe(list);
    observer.observe(node);

    return () => {
      node.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [node, list, active]);

  return { viewport, content, scrollable };
}

const toolIcons: Record<TraceToolKind, ReactNode> = {
  command: <IconConsole />,
  read: <IconFileText />,
  edit: <IconPencilLine />,
  write: <IconFileEdit />,
  search: <IconMagnifyingGlass />,
  list: <IconFolderOpen />,
  web: <IconGlobe />,
  plan: <IconChecklist />,
  skill: <IconSparklesTwo />,
  agent: <IconPeople />,
  delegate: <IconAgents />,
  tool: <IconHammer />,
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

// SAFETY: a finished turn folds into "Worked for …" and these chips: thinking time, commands and files edited. The agents it asked show as hand-off rows below, not as chips.
function TraceChips({ summary }: { summary: TraceSummary }) {
  const chips = [
    summary.thought !== null && (
      <AgentTraceChip key="thought" icon={<IconThinkingBubble />}>
        {`Thought for ${formatDuration(summary.thought)}`}
      </AgentTraceChip>
    ),
    summary.commands > 0 && (
      <AgentTraceChip key="commands" icon={<IconConsole />}>
        {plural(summary.commands, "command", "commands")}
      </AgentTraceChip>
    ),
    summary.edits > 0 && (
      <AgentTraceChip key="edits" icon={<IconPencilLine />}>
        {plural(summary.edits, "file edited", "files edited")}
      </AgentTraceChip>
    ),
  ].filter(Boolean);

  return chips.length > 0 ? <AgentTraceChips>{chips}</AgentTraceChips> : null;
}

function StepCodes({ step }: { step: Extract<TraceStep, { kind: "tool" }> }) {
  const codes = [
    step.command && (
      <AgentTraceCode key="command" icon={<IconConsole />}>
        {step.command}
      </AgentTraceCode>
    ),
    step.pattern && (
      <AgentTraceCode key="pattern" icon={<IconMagnifyingGlass />}>
        {step.pattern}
      </AgentTraceCode>
    ),
    step.path && <AgentTraceCode key="path">{step.path}</AgentTraceCode>,
  ].filter(Boolean);

  return codes.length > 0 ? <AgentTraceCodes>{codes}</AgentTraceCodes> : null;
}

function toolMeta(step: Extract<TraceStep, { kind: "tool" }>): ReactNode {
  const duration = step.duration === null ? null : formatDuration(step.duration);

  if (step.status === "failed") return duration ? `Failed · ${duration}` : "Failed";
  if (step.note) return step.note;

  return duration;
}

function ThoughtText({ text, streaming }: { text: string; streaming: boolean }) {
  return <AgentTraceThought>{useRevealedText(text, streaming)}</AgentTraceThought>;
}

function TraceStepItem({ step }: { step: TraceStep }) {
  return Match.value(step).pipe(
    Match.discriminatorsExhaustive("kind")({
      thought: (thought) => (
        <AgentTraceStep
          icon={<IconThinkingBubble />}
          status={thought.status}
          title={
            thought.status === "active" || thought.duration === null
              ? "Thinking"
              : `Thought for ${formatDuration(thought.duration)}`
          }
          collapsible={thought.text.trim() !== ""}
        >
          {thought.text.trim() ? (
            <ThoughtText text={thought.text.trim()} streaming={thought.status === "active"} />
          ) : null}
        </AgentTraceStep>
      ),
      narration: (narration) => (
        <AgentTraceStep
          icon={<IconNoteText />}
          status={narration.status}
          title={narration.status === "active" ? "Writing notes" : "Notes"}
        >
          <div className="min-w-0 text-muted-foreground">
            <ResponseMarkdown
              text={narration.text}
              streaming={narration.status === "active"}
              animated={false}
            />
          </div>
        </AgentTraceStep>
      ),
      effort: (effort) => (
        <AgentTraceStep icon={<IconGauge />} title="Effort">
          <AgentTraceThought>{effortStepText(effort.change)}</AgentTraceThought>
        </AgentTraceStep>
      ),
      sent: () => <AgentTraceStep icon={<IconBubbleText />} title="Sent you a message" />,
      // SAFETY: a command reads as the command itself, written out in monospace, as in the opened work summary of the template.
      tool: (tool) =>
        tool.tool === "command" && tool.command ? (
          <AgentTraceStep
            icon={tool.status === "waiting" ? <IconShieldCheck /> : toolIcons.command}
            status={tool.status}
            title={<span className="font-mono text-xs">{tool.command}</span>}
            meta={toolMeta(tool)}
          />
        ) : (
          <AgentTraceStep
            icon={tool.status === "waiting" ? <IconShieldCheck /> : toolIcons[tool.tool]}
            status={tool.status}
            title={tool.title}
            meta={toolMeta(tool)}
          >
            <StepCodes step={tool} />
          </AgentTraceStep>
        ),
      reads: (reads) => (
        <AgentTraceStep
          icon={<IconFolderOpen />}
          title={`Explored ${reads.paths.length} files`}
          meta={reads.duration === null ? undefined : formatDuration(reads.duration)}
          collapsible
        >
          <AgentTraceCodes className="flex-col items-start">
            {reads.paths.map((path, index) => (
              <AgentTraceCode key={index} icon={<IconFileText />}>
                {path}
              </AgentTraceCode>
            ))}
          </AgentTraceCodes>
        </AgentTraceStep>
      ),
    }),
  );
}

const cutShort = {
  failed: { tone: "failed", Icon: IconExclamationTriangle, verb: "Failed" },
  interrupted: { tone: "stopped", Icon: IconExclamationTriangle, verb: "Interrupted" },
  stopped: { tone: "stopped", Icon: IconStopCircle, verb: "Stopped" },
} as const;

// SAFETY: while the agent works the line shows one spinner, the current step and its time; a finished turn reads "Worked for …" with its chips.
function TraceSummaryLine({ view, agent }: { view: AgentTraceView; agent: AgentIdentity }) {
  const took = formatDuration(
    view.endedAt === null ? 0 : Math.max(0, (view.endedAt - view.startedAt) / 1000),
  );

  const live = view.outcome === "working" || view.outcome === "waiting";

  // SAFETY: working and waiting share one persistent live region whose content swaps inside it, so moving to an approval wait is announced instead of lost with a remounted region.
  return (
    <AgentTraceSwap value={live ? "live" : view.outcome}>
      {Match.value(view.outcome).pipe(
        Match.whenOr("working", "waiting", (outcome) => (
          <>
            <AgentTraceStatus>
              <AgentTraceSwap value={outcome}>
                {outcome === "working" ? (
                  <>
                    <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
                    <span className="text-foreground">{view.current ?? "Working"}</span>
                    <span className="sr-only">{agent.name} working</span>
                  </>
                ) : (
                  <AgentTraceOutcome tone="waiting" icon={<IconShieldCheck aria-hidden="true" />}>
                    Waiting for your approval
                  </AgentTraceOutcome>
                )}
              </AgentTraceSwap>
            </AgentTraceStatus>
            <LiveClock startedAt={view.startedAt} />
          </>
        )),
        Match.whenOr("failed", "interrupted", "stopped", (outcome) => {
          const { tone, Icon, verb } = cutShort[outcome];

          return (
            <>
              <AgentTraceOutcome
                tone={tone}
                icon={<Icon aria-hidden="true" />}
              >{`${verb} after ${took}`}</AgentTraceOutcome>
              <TraceChips summary={view.summary} />
            </>
          );
        }),
        Match.orElse(() => (
          <>
            <span>{`${view.thoughtOnly ? "Thought" : "Worked"} for ${took}`}</span>
            <TraceChips summary={view.summary} />
          </>
        )),
      )}
    </AgentTraceSwap>
  );
}

export const PrimaryRunTrace = memo(function PrimaryRunTrace({
  activity,
  agentLabel,
  bots,
  previous,
}: {
  activity: PrimaryActivity;
  agentLabel: string;
  bots: Bots;
  previous: string | null;
}) {
  const section = useRef<HTMLElement>(null);
  const placedAfter = useRef(previous);

  // SAFETY: the chain of thought moves below a message the agent sent once more work follows it; fading it in where it lands keeps that move from reading as a jump.
  useLayoutEffect(() => {
    if (placedAfter.current === previous) return;
    placedAfter.current = previous;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

    section.current?.animate(
      reduce
        ? { opacity: [0, 1] }
        : { opacity: [0, 1], transform: ["translateY(4px)", "translateY(0)"] },
      { duration: reduce ? 150 : 200, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
    );
  }, [previous]);

  const identify = useIdentify(agentLabel, bots);
  const agent = identify(activity.agent ?? { botId: null, name: agentLabel });
  const view = useMemo(() => agentTrace(activity), [activity]);
  const active = view.outcome === "working" || view.outcome === "waiting";
  // SAFETY: the opened steps of a long Run scroll inside a 208px viewport, so they never take over the transcript.
  const { viewport, content, scrollable } = useFollowTail(active);

  return (
    <section
      ref={section}
      data-slot="run-trace"
      aria-label={activity.agent ? `${agent.name} activity` : "Agent activity"}
      className="offscreen-entry min-w-0 space-y-2 ps-8"
    >
      <AgentTrace aria-busy={active}>
        <AgentTraceTrigger>
          <TraceSummaryLine view={view} agent={agent} />
        </AgentTraceTrigger>
        <AgentTraceContent>
          {/* SAFETY: the panel clips anything outside it, so the scroll viewport draws its focus ring inside its edges. */}
          <ScrollArea
            className="flex max-h-52 flex-col"
            focusRing="inset"
            viewportProps={{
              ref: viewport,
              tabIndex: scrollable ? 0 : undefined,
            }}
          >
            <AgentTraceSteps ref={content}>
              {view.steps.map((step) => (
                <TraceStepItem key={step.id} step={step} />
              ))}
            </AgentTraceSteps>
          </ScrollArea>
        </AgentTraceContent>
      </AgentTrace>
      {view.thinking && <ThinkingPreview text={view.thinking} />}
    </section>
  );
});

export type HandOffItem =
  | { kind: "delegation"; delegation: Delegation }
  | { kind: "mission"; entry: StartedMission }
  | { kind: "conversation"; entry: StartedConversation };

const handOffId = (item: HandOffItem) =>
  item.kind === "delegation" ? item.delegation.id : item.entry.id;

function handOffSummary(items: ReadonlyArray<HandOffItem>): string {
  const count = (kind: HandOffItem["kind"]) => items.filter((item) => item.kind === kind).length;
  const conversations = count("conversation");
  const delegations = count("delegation");
  const missions = count("mission");

  return [
    conversations > 0 && plural(conversations, "conversation", "conversations"),
    delegations > 0 && plural(delegations, "delegated mission", "delegated missions"),
    missions > 0 && plural(missions, "started mission", "started missions"),
  ]
    .filter(Boolean)
    .join(" and ");
}

// SAFETY: hand-offs show one line each, on the answer's indent, under a line that folds them and links to Activity, where each one is followed in full.
export function HandOffs({
  items,
  agentLabel,
  bots,
}: {
  items: ReadonlyArray<HandOffItem>;
  agentLabel: string;
  bots: Bots;
}) {
  const openActivity = useContext(ActivityLinkContext);
  const openConversation = useContext(OpenConversationContext);
  const { view } = useDesktopState();
  const identify = useIdentify(agentLabel, bots);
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
          <IconChevronDownSmall
            aria-hidden="true"
            className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
          />
        </CollapsibleTrigger>
        <Button type="button" variant="link" size="xs" onClick={() => openActivity()}>
          Open Activity
          <IconArrowRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      </div>
      <CollapsibleContent>
        <ul className="mt-2 space-y-1">
          {items.map((item) => {
            if (item.kind === "conversation") {
              const conversation =
                view.status === "ready"
                  ? view.snapshot.agentConversations.find(
                      (saved) => saved.id === item.entry.conversationId,
                    )
                  : undefined;

              const agent = identify(item.entry.assignee);

              return (
                <li key={handOffId(item)}>
                  <button
                    type="button"
                    aria-label={`Open conversation ${item.entry.title}`}
                    onClick={() => openConversation(item.entry.threadId)}
                    className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <AgentAvatar avatar={agent.avatar} className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{item.entry.title}</span>
                    {conversation && <WorkStatus status={conversationWorkStatus(conversation)} />}
                  </button>
                </li>
              );
            }

            if (item.kind === "mission") {
              const started =
                view.status === "ready"
                  ? view.snapshot.missions.find((mission) => mission.id === item.entry.missionId)
                  : undefined;

              const working =
                view.status === "ready" &&
                view.snapshot.activity.some((entry) => entry.missionId === item.entry.missionId);

              return (
                <li key={handOffId(item)} className="flex min-w-0 items-center gap-2.5">
                  <IconForkCode aria-hidden="true" className="size-4 shrink-0" />
                  {started ? (
                    <Link
                      to="/missions/$missionId"
                      params={{ missionId: started.id }}
                      className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
                    >
                      {started.name}
                    </Link>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      A mission that was deleted
                    </span>
                  )}
                  {started && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <MissionStatusIcon status={missionStatus(working)} />
                      {missionStatus(working)}
                    </span>
                  )}
                </li>
              );
            }

            const { delegation } = item;

            return (
              <li key={handOffId(item)}>
                <button
                  type="button"
                  onClick={() => openActivity(delegation.id)}
                  className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <IconAgents aria-hidden="true" className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{delegation.mission}</span>
                  <WorkStatus status={delegation.status} />
                </button>
              </li>
            );
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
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

  return (
    <div className="space-y-3">
      <AgentTraceSteps>
        <AgentTraceStep icon={<IconAgents />} title="Mission">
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
            icon={<IconHammer />}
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
        {delegation.text && (
          <AgentTraceStep
            icon={<IconNoteText />}
            status={active ? "active" : "complete"}
            title={active ? "Answering" : "Answer"}
          >
            <ResponseMarkdown text={delegation.text} streaming={active} />
          </AgentTraceStep>
        )}
      </AgentTraceSteps>
      <RunFailure delegation={delegation} label="Delegated mission error details" />
    </div>
  );
}
