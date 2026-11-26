import { IconPan } from "@central-icons-react/round-filled-radius-3-stroke-2/IconPan";
import { IconArrowRotateClockwise } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowRotateClockwise";
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText";
import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist";
import { IconCheckmark1Small } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1Small";
import { IconCircleCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleCheck";
import { IconCircleDashed } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleDashed";
import { IconConsole } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconConsole";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import { IconFileEdit } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileEdit";
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText";
import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen";
import { IconGauge } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGauge";
import { IconGlobe } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconGlobe";
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass";
import { IconPencilLine } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencilLine";
import { IconPeople } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPeople";
import { IconShieldCheck } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconShieldCheck";
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo";
import { IconStopCircle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconStopCircle";
import { IconThinkingBubble } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconThinkingBubble";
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
  AgentTraceDiff,
  AgentTraceMessage,
  AgentTraceOutcome,
  AgentTraceOutput,
  AgentTraceStep,
  AgentTraceSteps,
  AgentTraceSwap,
  AgentTraceThought,
  AgentTraceTrigger,
} from "@chef/ui/components/agent-trace";
import { Bubble, BubbleContent } from "@chef/ui/components/bubble";
import { Button } from "@chef/ui/components/button";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageGroup,
  MessageHeader,
} from "@chef/ui/components/message";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useEffect, useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

// SAFETY: the desktop pan and its toss animation live in apps/desktop app/styles.css; they are reproduced here so the live status line looks exactly like the product.
const panStyles = `
[data-slot="cooking-pan"] > path { transform-box: fill-box; transform-origin: center; animation: 1.4s ease-in-out infinite cooking-pan-hop; }
[data-slot="cooking-pan"] > path:nth-child(1) { transform-box: view-box; transform-origin: 21px 12px; animation-name: cooking-pan-toss; }
[data-slot="cooking-pan"] > path:nth-child(2), [data-slot="cooking-pan"] > path:nth-child(6) { animation-name: cooking-pan-flip; }
[data-slot="cooking-pan"] > path:nth-child(2) { animation-delay: 120ms; }
[data-slot="cooking-pan"] > path:nth-child(4) { animation-delay: 80ms; }
[data-slot="cooking-pan"] > path:nth-child(5) { animation-delay: 160ms; }
[data-slot="cooking-pan"] > path:nth-child(6) { animation-delay: 240ms; }
@keyframes cooking-pan-toss { 0%, 50%, 100% { transform: rotate(0deg); } 15% { transform: rotate(6deg); } 32% { transform: rotate(-2deg); } }
@keyframes cooking-pan-hop { 0%, 12%, 60%, 100% { transform: translateY(0); } 35% { transform: translateY(-3px); } }
@keyframes cooking-pan-flip { 0%, 12%, 60%, 100% { transform: translateY(0) rotate(0deg); } 35% { transform: translateY(-3px) rotate(40deg); } }
@media (prefers-reduced-motion: reduce) { [data-slot="cooking-pan"] > path { animation: none; } }
`;

const phrases = [
  "Simmering",
  "Deglazing",
  "Reducing the sauce",
  "Folding in the egg whites",
  "Skimming the stock",
  "Adjusting the seasoning",
  "Firing table four",
  "Yes, chef",
];

function CookingPan() {
  return (
    <>
      {/* oxlint-disable-next-line shadcn/no-inline-styles */}
      <style>{panStyles}</style>
      <IconPan
        aria-hidden="true"
        mode="raw"
        data-slot="cooking-pan"
        className="size-3.5 shrink-0 overflow-visible text-muted-foreground"
      />
    </>
  );
}

function CookingStatus({ phrase, agent }: { phrase: string; agent: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <CookingPan />
      <span
        key={phrase}
        aria-hidden="true"
        className="inline-flex transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity"
      >
        <ThinkingShimmer>{phrase}</ThinkingShimmer>
      </span>
      <span className="sr-only">{agent} working</span>
    </span>
  );
}

function Bot({
  color,
  ink = "#fff",
  mouth = false,
}: {
  color: string;
  ink?: string;
  mouth?: boolean;
}) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <rect width="20" height="20" rx="10" fill={color} />
      <rect x="5.6" y="7.4" width="2.4" height="3.6" rx="1.2" fill={ink} />
      <rect x="12" y="7.4" width="2.4" height="3.6" rx="1.2" fill={ink} />
      {mouth ? (
        <path
          d="M7.5 13.6q2.5 1.8 5 0"
          stroke={ink}
          strokeWidth="1.3"
          fill="none"
          strokeLinecap="round"
        />
      ) : null}
    </svg>
  );
}

const lead = { name: "Lead", avatar: <Bot color="#6366f1" mouth /> };
const reviewer = { name: "Reviewer", avatar: <Bot color="#f59e0b" ink="#3b2304" /> };
const dev = { name: "Dev", avatar: <Bot color="#10b981" ink="#03291c" mouth /> };

function Chips() {
  return (
    <AgentTraceChips>
      <AgentTraceChip icon={<IconConsole />}>3 commands</AgentTraceChip>
      <AgentTraceChip icon={<IconFileText />}>5 files read</AgentTraceChip>
      <AgentTraceChip icon={<IconPencilLine />}>
        2 edits <AgentTraceDiff additions={45} deletions={9} />
      </AgentTraceChip>
      <AgentTraceChip
        icon={<span className="inline-flex size-3 *:size-full">{reviewer.avatar}</span>}
      >
        Reviewer
      </AgentTraceChip>
    </AgentTraceChips>
  );
}

function ReviewerConversation({ live = false }: { live?: boolean }) {
  return (
    <AgentTraceConversation aria-label="Conversation between Lead and Reviewer">
      <AgentTraceMessage author={lead.name} avatar={lead.avatar} meta="asked · 10:42">
        <p>
          Can you check whether the projection still orders delegated replies after the tool steps
          they belong to? Focus on <code className="font-mono text-xs">thread-projection.ts</code>.
        </p>
      </AgentTraceMessage>
      <AgentTraceMessage author={reviewer.name} avatar={reviewer.avatar} meta="asked Dev">
        <p>Do replays still go through the projector on reconnect?</p>
      </AgentTraceMessage>
      <AgentTraceMessage author={dev.name} avatar={dev.avatar} meta="answered Reviewer · 9s">
        <p>
          Yes, every event is replayed in sequence order, so the fix only has to hold in the
          projector.
        </p>
      </AgentTraceMessage>
      <AgentTraceMessage
        author={reviewer.name}
        avatar={reviewer.avatar}
        meta={live ? "is working…" : "answered · 38s"}
        live={live}
      >
        {live ? null : (
          <p>
            Ordering is fine, but a reply that arrives after{" "}
            <code className="font-mono text-xs">settled</code> lands in a new turn. Keep it in the
            open turn until the Run ends.
          </p>
        )}
      </AgentTraceMessage>
    </AgentTraceConversation>
  );
}

function CompletedSteps() {
  return (
    <AgentTraceSteps>
      <AgentTraceStep icon={<IconThinkingBubble />} title="Thought" meta="4s">
        <AgentTraceThought>
          The flaky test fails only when a delegated reply streams after the tool step settles. Find
          where the projection closes the turn, then ask Reviewer to confirm the ordering.
        </AgentTraceThought>
      </AgentTraceStep>
      <AgentTraceStep
        icon={<IconChecklist />}
        title="Planned 3 tasks"
        meta="3 of 3 done"
        collapsible
      >
        <ul className="space-y-1 text-muted-foreground">
          {[
            "Find where the turn closes",
            "Keep late replies in the open turn",
            "Run the projection tests",
          ].map((task) => (
            <li key={task} className="flex items-center gap-1.5">
              <IconCheckmark1Small
                aria-hidden="true"
                className="size-4 shrink-0 text-diff-added-foreground"
              />
              {task}
            </li>
          ))}
        </ul>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconMagnifyingGlass />} title="Searched the code" meta="3 matches">
        <AgentTraceCodes>
          <AgentTraceCode>settled</AgentTraceCode>
          <AgentTraceCode>apps/desktop/src/renderer/pages/mission</AgentTraceCode>
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconFolderOpen />} title="Explored 5 files" meta="0.8s" collapsible>
        <AgentTraceCodes className="flex-col items-start">
          {[
            "model/thread-projection.ts",
            "model/cooking-phrases.ts",
            "ui/MissionThread.tsx",
            "ui/RunningSubagents.tsx",
            "tests/thread-projection.test.ts",
          ].map((file) => (
            <AgentTraceCode key={file} icon={<IconFileText />}>
              {file}
            </AgentTraceCode>
          ))}
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep
        avatar={reviewer.avatar}
        title={<>Talked to Reviewer</>}
        meta="2 messages · 38s"
        collapsible
        defaultOpen
      >
        <ReviewerConversation />
      </AgentTraceStep>
      <AgentTraceStep
        icon={<IconPencilLine />}
        title="Edited thread-projection.ts"
        meta={<AgentTraceDiff additions={42} deletions={8} />}
      />
      <AgentTraceStep
        icon={<IconPencilLine />}
        title="Edited thread-projection.test.ts"
        meta={<AgentTraceDiff additions={3} deletions={1} />}
      />
      <AgentTraceStep icon={<IconGauge />} title="Raised effort to high" meta="Auto">
        <AgentTraceThought>
          The failing case depends on event timing; a deeper pass is worth it.
        </AgentTraceThought>
      </AgentTraceStep>
      <AgentTraceStep
        icon={<IconConsole />}
        status="failed"
        title="Ran the projection tests"
        meta="exit 1 · 2.4s"
      >
        <AgentTraceCodes>
          <AgentTraceCode>bun test thread-projection</AgentTraceCode>
        </AgentTraceCodes>
        <AgentTraceOutput status="1 failed · 23 passed">
          {"✗ keeps a late reply in the open turn\n  Expected turns: 1\n  Received turns: 2"}
        </AgentTraceOutput>
      </AgentTraceStep>
      <AgentTraceStep
        icon={<IconPencilLine />}
        title="Edited thread-projection.ts"
        meta={<AgentTraceDiff additions={1} deletions={1} />}
      />
      <AgentTraceStep
        icon={<IconConsole />}
        title="Ran the projection tests again"
        meta="exit 0 · 2.1s"
      >
        <AgentTraceCodes>
          <AgentTraceCode>bun test thread-projection</AgentTraceCode>
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconShieldCheck />} title="You approved a command" meta="after 6s">
        <AgentTraceCodes>
          <AgentTraceCode>
            git commit -m "fix(thread): keep late replies in the open turn"
          </AgentTraceCode>
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconCircleCheck />} title="Done" meta="1m 12s" />
    </AgentTraceSteps>
  );
}

const meta = {
  title: "Agents/Agent Trace",
  component: AgentTrace,
  parameters: {
    layout: "padded",
    docs: {
      description: {
        component:
          "Proposal for the redesigned status line (chain of thoughts). The live header keeps the tossing pan and the rotating cooking phrase, then adds the elapsed time and the current step. Once the Run ends, the header names the agent, the time it worked and compact chips for what it did. Opening it shows the ordered steps on a rail: one small icon per kind of work, an avatar for each agent it talked to, and that conversation inline.",
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-2xl py-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AgentTrace>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Completed: Story = {
  render: () => (
    <AgentTrace defaultOpen>
      <AgentTraceTrigger>
        <AgentTraceAgent avatar={lead.avatar}>Lead</AgentTraceAgent>
        <span>worked for 1m 12s</span>
        <Chips />
      </AgentTraceTrigger>
      <AgentTraceContent>
        <CompletedSteps />
      </AgentTraceContent>
    </AgentTrace>
  ),
  play: async ({ canvas }) => {
    const trigger = canvas.getByRole("button", { name: /Lead worked for 1m 12s/ });
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByRole("region", { name: /Lead worked for 1m 12s/ })).toBeVisible();
    await waitFor(() =>
      expect(
        canvas.getByRole("log", { name: "Conversation between Lead and Reviewer" }),
      ).toBeVisible(),
    );

    const files = canvas.getByRole("button", { name: /Explored 5 files/ });
    await userEvent.click(files);
    await waitFor(() => expect(canvas.getByText("ui/RunningSubagents.tsx")).toBeVisible());

    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  },
};

type LiveStep = {
  title: string;
  live: string;
  icon?: ReactNode;
  avatar?: ReactNode;
  meta?: ReactNode;
  body?: (active: boolean) => ReactNode;
  status?: "waiting";
  sends?: string;
};

const liveSteps: LiveStep[] = [
  {
    title: "Thought",
    live: "Thinking",
    icon: <IconThinkingBubble />,
    meta: "4s",
    sends: "On it: I'll find where late replies split the turn, check with Reviewer, then fix it.",
    body: () => (
      <AgentTraceThought>
        The flaky test fails only when a delegated reply streams after the tool step settles.
      </AgentTraceThought>
    ),
  },
  {
    title: "Searched the code",
    live: "Searching for settled",
    icon: <IconMagnifyingGlass />,
    meta: "3 matches",
    body: () => (
      <AgentTraceCodes>
        <AgentTraceCode>settled</AgentTraceCode>
      </AgentTraceCodes>
    ),
  },
  {
    title: "Read thread-projection.ts",
    live: "Reading thread-projection.ts",
    icon: <IconFileText />,
    meta: "0.2s",
  },
  {
    title: "Talked to Reviewer",
    live: "Waiting for Reviewer",
    avatar: reviewer.avatar,
    meta: "2 messages · 38s",
    sends:
      "Reviewer confirmed the cause: a reply after the tool step lands in a new turn. Fixing it now.",
    body: (active) => <ReviewerConversation live={active} />,
  },
  {
    title: "Edited thread-projection.ts",
    live: "Editing thread-projection.ts",
    icon: <IconPencilLine />,
    meta: <AgentTraceDiff additions={42} deletions={8} />,
  },
  {
    title: "Ran the projection tests",
    live: "Running bun test",
    icon: <IconConsole />,
    meta: "exit 0 · 2.1s",
    body: (active) => (
      <>
        <AgentTraceCodes>
          <AgentTraceCode>bun test thread-projection</AgentTraceCode>
        </AgentTraceCodes>
        {active ? (
          <AgentTraceOutput>
            {"✓ orders delegated replies\n✓ keeps a late reply in the open turn"}
          </AgentTraceOutput>
        ) : null}
      </>
    ),
  },
  {
    title: "You approved a command",
    live: "Waiting for your approval",
    icon: <IconShieldCheck />,
    meta: "after 6s",
    status: "waiting",
    sends: "Fixed: late replies now stay in the open turn, and the projection tests pass.",
    body: () => (
      <AgentTraceCodes>
        <AgentTraceCode>
          git commit -m "fix(thread): keep late replies in the open turn"
        </AgentTraceCode>
      </AgentTraceCodes>
    ),
  },
];

function SentMessages({ run, texts, label }: { run: number; texts: string[]; label: string }) {
  if (!texts.length) return null;

  return (
    <Message aria-label={label}>
      <MessageAvatar className="size-8">
        <span className="flex size-8 *:size-full">{lead.avatar}</span>
      </MessageAvatar>
      <MessageContent>
        <MessageHeader>Lead</MessageHeader>
        <MessageGroup>
          {texts.map((text) => (
            <Bubble key={`${run}-${text}`} variant="muted">
              <BubbleContent>{text}</BubbleContent>
            </Bubble>
          ))}
        </MessageGroup>
      </MessageContent>
    </Message>
  );
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

function LiveTrace() {
  const [run, setRun] = useState(0);
  const [index, setIndex] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [idle, setIdle] = useState(0);
  const done = index >= liveSteps.length;

  useEffect(() => {
    if (done) return;
    const step = setTimeout(() => setIndex((value) => value + 1), index === 3 ? 4200 : 2200);

    return () => clearTimeout(step);
  }, [index, done, run]);

  useEffect(() => {
    if (done) return;
    const tick = setInterval(() => setSeconds((value) => value + 1), 1000);
    const turn = setInterval(() => setIdle((value) => value + 1), 6000);

    return () => {
      clearInterval(tick);
      clearInterval(turn);
    };
  }, [done, run]);

  const current = liveSteps[index];
  const sent = liveSteps
    .slice(0, Math.min(index, liveSteps.length))
    .flatMap((step, position) =>
      step.sends ? [{ text: step.sends, final: position === liveSteps.length - 1 }] : [],
    );

  const midThought = sent.filter((message) => !message.final).map((message) => message.text);
  const finalOutput = sent.filter((message) => message.final).map((message) => message.text);

  const waiting = current?.status === "waiting";
  const phrase = `${phrases[(index * 7 + idle + 3) % phrases.length]}…`;

  return (
    <div className="grid gap-6">
      <SentMessages run={run} texts={midThought} label="Messages Lead sent while working" />
      <AgentTrace defaultOpen>
        <AgentTraceTrigger>
          <AgentTraceSwap value={done ? "done" : waiting ? "waiting" : "working"}>
            {done ? (
              <>
                <AgentTraceAgent avatar={lead.avatar}>Lead</AgentTraceAgent>
                <span>worked for {clock(seconds)}</span>
                <AgentTraceChips>
                  <AgentTraceChip icon={<IconConsole />}>1 command</AgentTraceChip>
                  <AgentTraceChip icon={<IconPencilLine />}>
                    1 edit <AgentTraceDiff additions={42} deletions={8} />
                  </AgentTraceChip>
                  <AgentTraceChip
                    icon={<span className="inline-flex size-3 *:size-full">{reviewer.avatar}</span>}
                  >
                    Reviewer
                  </AgentTraceChip>
                </AgentTraceChips>
              </>
            ) : waiting ? (
              <AgentTraceOutcome tone="waiting" icon={<IconShieldCheck aria-hidden="true" />}>
                Waiting for your approval
              </AgentTraceOutcome>
            ) : (
              <>
                <CookingStatus phrase={phrase} agent="Lead" />
                <AgentTraceDetail>{clock(seconds)}</AgentTraceDetail>
                {current ? <AgentTraceDetail>{current.live}</AgentTraceDetail> : null}
              </>
            )}
          </AgentTraceSwap>
        </AgentTraceTrigger>
        <AgentTraceContent>
          <AgentTraceSteps>
            {liveSteps.slice(0, Math.min(index + 1, liveSteps.length)).flatMap((step, position) => {
              const active = position === index;

              return [
                <AgentTraceStep
                  key={`${run}-${step.title}`}
                  icon={step.icon}
                  avatar={step.avatar}
                  status={active ? (step.status ?? "active") : "complete"}
                  title={active ? step.live : step.title}
                  meta={active ? undefined : step.meta}
                  collapsible={step.avatar != null}
                  defaultOpen
                >
                  {step.body?.(active)}
                </AgentTraceStep>,
                ...(step.sends && !active
                  ? [
                      <AgentTraceStep
                        key={`${run}-${step.title}-sent`}
                        icon={<IconBubbleText />}
                        title="Sent you a message"
                        meta={
                          position === liveSteps.length - 1 ? "final output, below" : "shown above"
                        }
                      />,
                    ]
                  : []),
              ];
            })}
            {done ? (
              <AgentTraceStep
                key={`${run}-done`}
                icon={<IconCircleCheck />}
                title="Done"
                meta={clock(seconds)}
              />
            ) : null}
          </AgentTraceSteps>
        </AgentTraceContent>
      </AgentTrace>
      <SentMessages run={run} texts={finalOutput} label="Lead's final output" />
      <Button
        variant="outline"
        className="justify-self-start"
        onClick={() => {
          setRun((value) => value + 1);
          setIndex(0);
          setSeconds(0);
          setIdle(0);
        }}
      >
        <IconArrowRotateClockwise data-icon="inline-start" />
        Replay the Run
      </Button>
    </div>
  );
}

export const Live: Story = {
  render: () => <LiveTrace />,
};

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 border-b border-border/60 pb-4 last:border-0">
      <span className="text-xs text-muted-foreground/70">{label}</span>
      {children}
    </div>
  );
}

export const StatusLines: Story = {
  render: () => (
    <div className="grid gap-4">
      <Line label="Working, collapsed: the pan and phrase stay; elapsed time and the current step follow">
        <AgentTrace>
          <AgentTraceTrigger>
            <CookingStatus phrase="Reducing the sauce…" agent="Lead" />
            <AgentTraceDetail>0:42</AgentTraceDetail>
            <AgentTraceDetail>Running bun test thread-projection</AgentTraceDetail>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Working, talking to another agent">
        <AgentTrace>
          <AgentTraceTrigger>
            <CookingStatus phrase="Skimming the stock…" agent="Lead" />
            <AgentTraceDetail>1:05</AgentTraceDetail>
            <AgentTraceDetail>
              <span className="inline-flex items-center gap-1">
                Waiting for
                <span className="inline-flex size-3.5 *:size-full">{reviewer.avatar}</span>
                Reviewer
              </span>
            </AgentTraceDetail>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Waiting for approval">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceOutcome tone="waiting" icon={<IconShieldCheck aria-hidden="true" />}>
              Waiting for your approval
            </AgentTraceOutcome>
            <AgentTraceDetail>
              <code className="font-mono text-xs">git push origin fix/late-replies</code>
            </AgentTraceDetail>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Completed">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={lead.avatar}>Lead</AgentTraceAgent>
            <span>worked for 1m 12s</span>
            <Chips />
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Thought only, no tools">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={dev.avatar}>Dev</AgentTraceAgent>
            <span>thought for 6s</span>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Failed">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={lead.avatar}>Lead</AgentTraceAgent>
            <AgentTraceOutcome tone="failed" icon={<IconExclamationTriangle aria-hidden="true" />}>
              failed after 24s
            </AgentTraceOutcome>
            <AgentTraceChips>
              <AgentTraceChip icon={<IconConsole />}>2 commands</AgentTraceChip>
            </AgentTraceChips>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Stopped">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={lead.avatar}>Lead</AgentTraceAgent>
            <AgentTraceOutcome tone="stopped" icon={<IconStopCircle aria-hidden="true" />}>
              stopped after 9s
            </AgentTraceOutcome>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
    </div>
  ),
};

export const AgentConversation: Story = {
  render: () => (
    <AgentTrace defaultOpen>
      <AgentTraceTrigger>
        <AgentTraceAgent avatar={lead.avatar}>Lead</AgentTraceAgent>
        <span>worked for 41s</span>
        <AgentTraceChips>
          <AgentTraceChip
            icon={<span className="inline-flex size-3 *:size-full">{reviewer.avatar}</span>}
          >
            Reviewer
          </AgentTraceChip>
          <AgentTraceChip
            icon={<span className="inline-flex size-3 *:size-full">{dev.avatar}</span>}
          >
            Dev
          </AgentTraceChip>
        </AgentTraceChips>
      </AgentTraceTrigger>
      <AgentTraceContent>
        <AgentTraceSteps>
          <AgentTraceStep icon={<IconThinkingBubble />} title="Thought" meta="2s">
            <AgentTraceThought>
              Reviewer knows the projection best; ask before editing it.
            </AgentTraceThought>
          </AgentTraceStep>
          <AgentTraceStep
            avatar={reviewer.avatar}
            title="Talked to Reviewer"
            meta="2 messages · 38s"
            collapsible
            defaultOpen
          >
            <ReviewerConversation />
          </AgentTraceStep>
          <AgentTraceStep
            icon={<IconPeople />}
            title="Delegated a mission to Dev"
            meta="Running"
            status="active"
          >
            <AgentTraceThought>
              Keep late replies in the open turn and add a regression test.
            </AgentTraceThought>
            <AgentTraceCodes>
              <AgentTraceCode>Tools: Read, Edit, Bash</AgentTraceCode>
            </AgentTraceCodes>
          </AgentTraceStep>
          <AgentTraceStep icon={<IconCircleDashed />} status="pending" title="Summarize for you" />
        </AgentTraceSteps>
      </AgentTraceContent>
    </AgentTrace>
  ),
};

const kinds: {
  icon: ReactNode;
  title: string;
  meta?: ReactNode;
  status?: "complete" | "active" | "pending" | "waiting" | "failed";
}[] = [
  { icon: <IconThinkingBubble />, title: "Thought", meta: "reasoning · 4s" },
  { icon: <IconBubbleText />, title: "Said", meta: "narration between tools" },
  { icon: <IconChecklist />, title: "Planned 3 tasks", meta: "1 of 3 done" },
  { icon: <IconMagnifyingGlass />, title: "Searched the code", meta: "grep · glob" },
  { icon: <IconGlobe />, title: "Searched the web", meta: "4 sources" },
  { icon: <IconFileText />, title: "Read a file", meta: "0.2s" },
  { icon: <IconFolderOpen />, title: "Explored 6 files", meta: "grouped reads" },
  {
    icon: <IconPencilLine />,
    title: "Edited a file",
    meta: <AgentTraceDiff additions={12} deletions={3} />,
  },
  { icon: <IconFileEdit />, title: "Created a file", meta: <AgentTraceDiff additions={48} /> },
  { icon: <IconConsole />, title: "Ran a command", meta: "exit 0 · 2.1s" },
  { icon: <IconSparklesTwo />, title: "Used a skill", meta: "ce-debug" },
  { icon: <IconGauge />, title: "Changed effort", meta: "medium → high" },
  { icon: <IconPeople />, title: "Delegated a mission", meta: "subagent" },
  { icon: <IconShieldCheck />, title: "Waiting for your approval", status: "waiting" },
  { icon: <IconConsole />, title: "Running a command", status: "active" },
  {
    icon: <IconExclamationTriangle />,
    title: "Failed to run a command",
    meta: "exit 1",
    status: "failed",
  },
  { icon: <IconCircleDashed />, title: "Not started", status: "pending" },
  { icon: <IconCircleCheck />, title: "Done", meta: "1m 12s" },
];

export const StepKinds: Story = {
  render: () => (
    <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
      <AgentTraceSteps>
        {kinds.slice(0, 9).map((kind) => (
          <AgentTraceStep
            key={kind.title}
            icon={kind.icon}
            title={kind.title}
            meta={kind.meta}
            status={kind.status}
          />
        ))}
      </AgentTraceSteps>
      <AgentTraceSteps>
        {kinds.slice(9).map((kind) => (
          <AgentTraceStep
            key={kind.title}
            icon={kind.icon}
            title={kind.title}
            meta={kind.meta}
            status={kind.status}
          />
        ))}
        <AgentTraceStep
          avatar={reviewer.avatar}
          title="Talked to Reviewer"
          meta="avatar replaces the icon"
        />
      </AgentTraceSteps>
    </div>
  ),
};
