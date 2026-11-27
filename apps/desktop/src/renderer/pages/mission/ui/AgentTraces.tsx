import { IconAgents } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgents";
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText";
import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { IconFileEdit } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileEdit";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen";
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
import { type AgentAvatarId, type AgentReference, type Bot, piAvatar } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import {
  AgentTrace,
  AgentTraceAgent,
  AgentTraceChip,
  AgentTraceChips,
  AgentTraceCode,
  AgentTraceCodes,
  AgentTraceContent,
  AgentTraceConversation,
  AgentTraceDetail,
  AgentTraceMessage,
  AgentTraceOutcome,
  AgentTraceStatus,
  AgentTraceStep,
  AgentTraceSteps,
  AgentTraceSwap,
  AgentTraceThought,
  AgentTraceTrigger,
  type AgentTraceStepStatus,
} from "@chef/ui/components/agent-trace";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Match } from "effect";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { AgentAvatar, botAvatarById } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import {
  agentTrace,
  conversationMeta,
  formatClock,
  formatDuration,
  type AgentTraceView,
  type TraceStep,
  type TraceSummary,
  type TraceToolKind,
} from "../model/agent-trace";
import { useCookingPhrase } from "../model/cooking-phrases";
import { effortStepText } from "../model/effort-step";
import type { Delegation, PrimaryActivity } from "../model/thread-projection";
import { CookingPan } from "./CookingPan";
import { delegationEntryId } from "./RunningSubagents";

type Bots = ReadonlyArray<Pick<Bot, "id" | "avatar">>;

export type AgentIdentity = { readonly name: string; readonly avatar: AgentAvatarId };

type Identify = (agent: AgentReference) => AgentIdentity;

type ConsultDelegation = Delegation & { consult: NonNullable<Delegation["consult"]> };

export const isConsult = (delegation: Delegation): delegation is ConsultDelegation =>
  delegation.consult !== null;

const isActive = (status: Delegation["status"]) =>
  ["preparing", "running", "awaiting-approval"].includes(status);

// SAFETY: the default agent is named like its bubbles (the harness name), so the status line and the conversation agree with the rest of the thread.
export function agentIdentity(agent: AgentReference, piLabel: string, bots: Bots): AgentIdentity {
  return agent.botId === null
    ? { name: piLabel, avatar: piAvatar }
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

// SAFETY: the live clock is its own leaf, so its one-second tick re-renders only the clock, never the opened steps; a settled trace reads its duration from event times.
function LiveClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(tick);
  }, []);

  return (
    <AgentTraceDetail aria-hidden="true">
      {formatClock(Math.max(0, (now - startedAt) / 1000))}
    </AgentTraceDetail>
  );
}

// SAFETY: while the agent works, a viewport scrolled to its end follows the steps as they grow in, frame by frame; scrolling up stops following until the reader comes back to the end. The steps mount only while the trace is open, so the viewport and list arrive through callback refs.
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

function TraceChips({ summary, identify }: { summary: TraceSummary; identify: Identify }) {
  const chips = [
    summary.commands > 0 && (
      <AgentTraceChip key="commands" icon={<IconConsole />}>
        {plural(summary.commands, "command", "commands")}
      </AgentTraceChip>
    ),
    summary.reads > 0 && (
      <AgentTraceChip key="reads" icon={<IconFileText />}>
        {plural(summary.reads, "file read", "files read")}
      </AgentTraceChip>
    ),
    summary.edits > 0 && (
      <AgentTraceChip key="edits" icon={<IconPencilLine />}>
        {plural(summary.edits, "file edited", "files edited")}
      </AgentTraceChip>
    ),
    summary.searches > 0 && (
      <AgentTraceChip key="searches" icon={<IconMagnifyingGlass />}>
        {plural(summary.searches, "search", "searches")}
      </AgentTraceChip>
    ),
    summary.others > 0 && (
      <AgentTraceChip key="others" icon={<IconHammer />}>
        {plural(summary.others, "other tool", "other tools")}
      </AgentTraceChip>
    ),
    ...summary.agents.map((reference) => {
      const agent = identify(reference);

      return (
        <AgentTraceChip
          key={`agent-${reference.botId ?? "pi"}`}
          icon={<AgentAvatar avatar={agent.avatar} className="size-3" />}
        >
          {agent.name}
        </AgentTraceChip>
      );
    }),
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

// SAFETY: an agent asked during the Run shows the exchange right in its step, as in the Agent Trace stories: the asked agent's avatar leads it and the thread holds every message, nested hand-offs included.
function ConversationStep({
  step,
  identify,
}: {
  step: Extract<TraceStep, { kind: "conversation" }>;
  identify: Identify;
}) {
  const agent = identify(step.agent);
  const requester = identify(step.delegation.consult.requestedBy);
  const messages = conversationMessages(step.delegation, identify);
  const failure =
    (step.delegation.status === "failed" || step.delegation.status === "interrupted") &&
    step.delegation.statusMessage;

  return (
    <AgentTraceStep
      avatar={<AgentAvatar avatar={agent.avatar} />}
      status={step.status}
      title={step.title}
      meta={conversationMeta(step, said(messages))}
      collapsible
      defaultOpen
    >
      <ConversationThread
        label={`Conversation between ${requester.name} and ${agent.name}`}
        messages={messages}
      />
      {failure ? <AgentTraceThought>{failure}</AgentTraceThought> : null}
    </AgentTraceStep>
  );
}

function TraceStepItem({ step, identify }: { step: TraceStep; identify: Identify }) {
  return Match.value(step).pipe(
    Match.discriminatorsExhaustive("kind")({
      thought: (thought) => (
        <AgentTraceStep
          icon={<IconThinkingBubble />}
          status={thought.status}
          title={thought.status === "active" ? "Thinking" : "Thought"}
          meta={thought.duration === null ? undefined : formatDuration(thought.duration)}
        >
          {thought.text.trim() ? (
            <AgentTraceThought>{thought.text.trim()}</AgentTraceThought>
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
            <ResponseMarkdown text={narration.text} />
          </div>
        </AgentTraceStep>
      ),
      effort: (effort) => (
        <AgentTraceStep icon={<IconGauge />} title="Effort">
          <AgentTraceThought>{effortStepText(effort.change)}</AgentTraceThought>
        </AgentTraceStep>
      ),
      sent: () => <AgentTraceStep icon={<IconBubbleText />} title="Sent you a message" />,
      tool: (tool) => (
        <AgentTraceStep
          icon={tool.status === "waiting" ? <IconShieldCheck /> : toolIcons[tool.tool]}
          status={tool.status}
          title={tool.title}
          meta={toolMeta(tool)}
        >
          <StepCodes step={tool} />
        </AgentTraceStep>
      ),
      conversation: (conversation) => <ConversationStep step={conversation} identify={identify} />,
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
  failed: { tone: "failed", Icon: IconExclamationTriangle, verb: "failed" },
  interrupted: { tone: "stopped", Icon: IconExclamationTriangle, verb: "was interrupted" },
  stopped: { tone: "stopped", Icon: IconStopCircle, verb: "stopped" },
} as const;

function TraceSummaryLine({
  view,
  agent,
  phrase,
  identify,
}: {
  view: AgentTraceView;
  agent: AgentIdentity;
  phrase: string;
  identify: Identify;
}) {
  const took = formatDuration(
    view.endedAt === null ? 0 : Math.max(0, (view.endedAt - view.startedAt) / 1000),
  );

  const live = view.outcome === "working" || view.outcome === "waiting";

  const who = (
    <AgentTraceAgent avatar={<AgentAvatar avatar={agent.avatar} />}>{agent.name}</AgentTraceAgent>
  );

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
                    <CookingPan className="text-muted-foreground" />
                    <span
                      key={phrase}
                      aria-hidden="true"
                      className="inline-flex transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity"
                    >
                      <ThinkingShimmer>{phrase}</ThinkingShimmer>
                    </span>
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
            {outcome === "working" && view.current && (
              <AgentTraceDetail>{view.current}</AgentTraceDetail>
            )}
          </>
        )),
        Match.whenOr("failed", "interrupted", "stopped", (outcome) => {
          const { tone, Icon, verb } = cutShort[outcome];

          return (
            <>
              {who}
              <AgentTraceOutcome
                tone={tone}
                icon={<Icon aria-hidden="true" />}
              >{`${verb} after ${took}`}</AgentTraceOutcome>
              <TraceChips summary={view.summary} identify={identify} />
            </>
          );
        }),
        Match.orElse(() => (
          <>
            {who}
            <span>{`${view.thoughtOnly ? "thought" : "worked"} for ${took}`}</span>
            <TraceChips summary={view.summary} identify={identify} />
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
  const view = useMemo(
    () => agentTrace(activity, (reference) => identify(reference).name),
    [activity, identify],
  );

  const active = view.outcome === "working" || view.outcome === "waiting";
  const phrase = useCookingPhrase(activity.runId, active, activity.steps.length);
  // SAFETY: the opened steps of a long Run scroll inside a 208px viewport, like the fold it replaced, so they never take over the transcript.
  const { viewport, content, scrollable } = useFollowTail(active);

  return (
    <section
      ref={section}
      data-slot="run-trace"
      aria-label={activity.agent ? `${agent.name} activity` : "Agent activity"}
      className="offscreen-entry min-w-0"
    >
      <AgentTrace aria-busy={active}>
        <AgentTraceTrigger>
          <TraceSummaryLine view={view} agent={agent} phrase={phrase} identify={identify} />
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
                <TraceStepItem key={step.id} step={step} identify={identify} />
              ))}
            </AgentTraceSteps>
          </ScrollArea>
        </AgentTraceContent>
      </AgentTrace>
    </section>
  );
});

function conversationLine(
  status: Delegation["status"],
  requesterIdentity: AgentIdentity,
  agentIdentity: AgentIdentity,
): ReactNode {
  const requester = <AgentName agent={requesterIdentity} />;
  const agent = <AgentName agent={agentIdentity} />;

  return Match.value(status).pipe(
    Match.when("completed", () => (
      <>
        {requester} talked to {agent}
      </>
    )),
    Match.when("failed", () => (
      <>
        {agent} couldn't answer {requester}
      </>
    )),
    Match.when("cancelled", () => (
      <>
        {requester} stopped talking to {agent}
      </>
    )),
    Match.when("interrupted", () => (
      <>
        {requester}'s conversation with {agent} was interrupted
      </>
    )),
    Match.when("awaiting-approval", () => (
      <>
        {requester} is talking to {agent} · Waiting for your approval
      </>
    )),
    Match.orElse(() => (
      <>
        {requester} is talking to {agent}
      </>
    )),
  );
}

// SAFETY: only an agent that could not answer turns the step red; a conversation stopped or interrupted midway reads like a cut-short tool step, matching "stopped talking to…".
const conversationStepStatus = (status: Delegation["status"]): AgentTraceStepStatus =>
  Match.value(status).pipe(
    Match.whenOr("preparing", "running", () => "active" as const),
    Match.when("awaiting-approval", () => "waiting" as const),
    Match.when("completed", () => "complete" as const),
    Match.when("failed", () => "failed" as const),
    Match.whenOr("cancelled", "interrupted", () => "pending" as const),
    Match.exhaustive,
  );

const conversationStepNotes: Partial<Record<Delegation["status"], string>> = {
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

const roundsOf = (delegation: ConsultDelegation): ConsultDelegation[] => [
  delegation,
  ...delegation.rounds.filter(isConsult),
];

type Said = {
  id: string;
  speaker: AgentIdentity;
  meta: string;
  text: string;
  live: boolean;
  nested: boolean;
};

// SAFETY: like the stories' "2 messages", the count is the conversation's own messages said so far; hand-offs inside it and an answer still being written are not counted.
const said = (messages: Said[]) =>
  messages.filter((message) => !message.nested && !message.live).length;

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

const elapsed = (from: string, to: string | null) =>
  to ? formatDuration(Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000)) : null;

// SAFETY: an agent's own asks are spliced in where they happened, so every exchange between agents reads as one flat thread instead of nested folds. The conversation's own two agents go unnamed in the meta ("asked · 10:42", "answered · 38s"); a hand-off names who it went to ("asked Dev", "answered Reviewer · 9s"), as in the Agent Trace stories.
function conversationMessages(
  delegation: ConsultDelegation,
  identify: Identify,
  nested = false,
): Said[] {
  return roundsOf(delegation).flatMap((round) => {
    const asker = identify(round.consult.requestedBy);
    const asked = identify(round.consult.agent);
    const live = isActive(round.status);
    const took = elapsed(round.startedAt, round.endedAt);
    const messages: Said[] = [
      {
        id: `${round.id}-question`,
        speaker: asker,
        meta: nested
          ? `asked ${asked.name}`
          : `asked · ${clockTime.format(Date.parse(round.startedAt))}`,
        text: round.mission,
        live: false,
        nested,
      },
      ...round.exchanges
        .filter(isConsult)
        .flatMap((exchange) => conversationMessages(exchange, identify, true)),
    ];

    // SAFETY: a live answer shows as soon as the agent is asked, shimmering while it works and streaming its text in; a cut-short ask with nothing said shows no answer.
    if (round.text || round.status === "completed" || live)
      messages.push({
        id: `${round.id}-answer`,
        speaker: asked,
        meta: live
          ? "is working…"
          : [nested ? `answered ${asker.name}` : "answered", took].filter(Boolean).join(" · "),
        text: round.text,
        live,
        nested,
      });

    return messages;
  });
}

function ConversationThread({ label, messages }: { label: string; messages: Said[] }) {
  return (
    <AgentTraceConversation aria-label={label}>
      {messages.map((message) => (
        <AgentTraceMessage
          key={message.id}
          author={message.speaker.name}
          avatar={<AgentAvatar avatar={message.speaker.avatar} />}
          meta={message.meta}
          live={message.live}
        >
          {message.text ? (
            <ResponseMarkdown text={message.text} streaming={message.live} />
          ) : message.live ? null : (
            <p className="text-muted-foreground">No response text was returned.</p>
          )}
        </AgentTraceMessage>
      ))}
    </AgentTraceConversation>
  );
}

function activeHandOff(delegation: Delegation): ConsultDelegation | undefined {
  const working = delegation.exchanges
    .filter(isConsult)
    .flatMap(roundsOf)
    .findLast((item) => isActive(item.status));

  return working && (activeHandOff(working) ?? working);
}

function RunFailure({
  delegation,
  summary,
  detailsLabel,
}: {
  delegation: Delegation;
  summary: string | null;
  detailsLabel: string;
}) {
  if (!delegation.statusMessage) return null;

  if (delegation.status !== "failed" && delegation.status !== "interrupted")
    return (
      <p className="mt-2 text-sm break-words text-muted-foreground">
        {isActive(delegation.status) ? (
          <ThinkingShimmer>{delegation.statusMessage}</ThinkingShimmer>
        ) : (
          delegation.statusMessage
        )}
      </p>
    );

  return (
    <div className="mt-2 space-y-2">
      {summary && (
        <p role="alert" className="text-xs text-muted-foreground">
          {summary}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring">
          Error details
        </summary>
        <div className="mt-2 overflow-hidden rounded-md border border-border bg-muted">
          <ScrollArea
            className="flex max-h-40 flex-col"
            viewportProps={{
              role: "region",
              "aria-label": detailsLabel,
            }}
          >
            <pre className="p-2 font-mono text-xs leading-5 whitespace-pre-wrap break-words">
              {delegation.statusMessage}
            </pre>
          </ScrollArea>
        </div>
      </details>
    </div>
  );
}

// SAFETY: one agent contacting another reads as a status line naming both; opening it shows one step led by the contacted agent's avatar, holding every exchange of the chain as a single flat thread, in the order it happened.
export const AgentConversation = memo(function AgentConversation({
  delegation,
  agentLabel,
  bots,
}: {
  delegation: ConsultDelegation;
  agentLabel: string;
  bots: Bots;
}) {
  const identify = useIdentify(agentLabel, bots);
  const requesterIdentity = identify(delegation.consult.requestedBy);
  const agentIdentity = identify(delegation.consult.agent);
  const requester = requesterIdentity.name;
  const agent = agentIdentity.name;
  const latest = roundsOf(delegation).at(-1)!;
  // SAFETY: the conversation's state is its latest ask, so a later ask still running keeps the whole fold working.
  const status = latest.status;
  const active = isActive(status);
  const working = active ? activeHandOff(latest) : undefined;
  const messages = conversationMessages(delegation, identify);
  const line = (
    <span className="inline-flex flex-wrap items-baseline gap-x-1">
      {conversationLine(status, requesterIdentity, agentIdentity)}
      {working && (
        <>
          {" · "}
          {conversationLine(
            working.status,
            identify(working.consult.requestedBy),
            identify(working.consult.agent),
          )}
        </>
      )}
    </span>
  );

  return (
    <section
      data-slot="run-trace"
      aria-label={`Conversation between ${requester} and ${agent}`}
      className="offscreen-entry min-w-0"
    >
      <AgentTrace aria-busy={active}>
        <AgentTraceTrigger>
          <AgentTraceSwap value={active ? "working" : "done"}>
            {active ? <AgentTraceStatus>{line}</AgentTraceStatus> : line}
          </AgentTraceSwap>
        </AgentTraceTrigger>
        <AgentTraceContent>
          <AgentTraceSteps>
            <AgentTraceStep
              avatar={<AgentAvatar avatar={agentIdentity.avatar} />}
              status={conversationStepStatus(status)}
              title={active ? `Talking to ${agent}` : `Talked to ${agent}`}
              meta={[conversationStepNotes[status], plural(said(messages), "message", "messages")]
                .filter(Boolean)
                .join(" · ")}
            >
              <ConversationThread
                label={`Conversation between ${requester} and ${agent}`}
                messages={messages}
              />
            </AgentTraceStep>
          </AgentTraceSteps>
        </AgentTraceContent>
      </AgentTrace>
      <RunFailure delegation={latest} summary={null} detailsLabel={`Error details for ${agent}`} />
    </section>
  );
});

const delegationStatusLabels: Record<Delegation["status"], string> = {
  preparing: "Starting",
  running: "Running",
  "awaiting-approval": "Waiting for your approval",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

export const DelegatedRun = memo(function DelegatedRun({ delegation }: { delegation: Delegation }) {
  const label = `Delegated mission · ${delegationStatusLabels[delegation.status]}`;
  const active = isActive(delegation.status);
  const latest = delegation.latestTool;

  return (
    <section
      id={delegationEntryId(delegation.id)}
      data-slot="run-trace"
      tabIndex={-1}
      aria-label="Delegated mission"
      className="offscreen-entry min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <AgentTrace aria-busy={active}>
        <AgentTraceTrigger>
          <AgentTraceSwap value={delegation.status}>
            {active ? (
              <AgentTraceStatus>
                <ThinkingShimmer>{label}</ThinkingShimmer>
              </AgentTraceStatus>
            ) : (
              <span>{label}</span>
            )}
          </AgentTraceSwap>
        </AgentTraceTrigger>
        <AgentTraceContent>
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
                key="tools"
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
                key="output"
                icon={<IconNoteText />}
                status={active ? "active" : "complete"}
                title={active ? "Answering" : "Answer"}
              >
                <ResponseMarkdown text={delegation.text} streaming={active} />
              </AgentTraceStep>
            )}
          </AgentTraceSteps>
        </AgentTraceContent>
      </AgentTrace>
      <RunFailure
        delegation={delegation}
        summary={
          delegation.status === "failed"
            ? "The delegated mission failed."
            : "The delegated mission was interrupted."
        }
        detailsLabel="Delegated mission error details"
      />
    </section>
  );
});
