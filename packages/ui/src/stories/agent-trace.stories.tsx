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
  AgentTraceDetails,
  AgentTraceField,
  AgentTraceGroup,
  AgentTraceInset,
  AgentTraceMessage,
  AgentTraceOutcome,
  AgentTraceOutput,
  AgentTraceStep,
  AgentTraceSteps,
  AgentTraceSwap,
  AgentTraceThought,
  AgentTraceTrigger,
  AgentTraceTyping,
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
import { Spinner } from "@chef/ui/components/spinner";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconBrowse } from "@pixilui/icons/react/browse";
import { IconChat } from "@pixilui/icons/react/chat";
import { IconCheck } from "@pixilui/icons/react/check";
import { IconChecklist } from "@pixilui/icons/react/checklist";
import { IconDone } from "@pixilui/icons/react/done";
import { IconEdit } from "@pixilui/icons/react/edit";
import { IconFile } from "@pixilui/icons/react/file";
import { IconFileEdit } from "@pixilui/icons/react/file-edit";
import { IconFolderOpen } from "@pixilui/icons/react/folder-open";
import { IconGauge } from "@pixilui/icons/react/gauge";
import { IconGuardrail } from "@pixilui/icons/react/guardrail";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconReasoning } from "@pixilui/icons/react/reasoning";
import { IconRegenerate } from "@pixilui/icons/react/regenerate";
import { IconSearch } from "@pixilui/icons/react/search";
import { IconStopCircle } from "@pixilui/icons/react/stop-circle";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { IconUsers } from "@pixilui/icons/react/users";
import { IconWarning } from "@pixilui/icons/react/warning";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import { expect, userEvent, waitFor } from "storybook/test";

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

function CookingStatus({ phrase, agent }: { phrase: string; agent: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
      <span
        key={phrase}
        aria-hidden="true"
        className="inline-flex text-foreground transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity"
      >
        {phrase}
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

const leadAvatar = <Bot color="#6366f1" mouth />;

const reviewerAvatar = <Bot color="#f59e0b" ink="#3b2304" />;

const devAvatar = <Bot color="#10b981" ink="#03291c" mouth />;

function Chips() {
  return (
    <AgentTraceChips>
      <AgentTraceChip icon={<IconTerminal />}>3 commands</AgentTraceChip>
      <AgentTraceChip icon={<IconFile />}>5 files read</AgentTraceChip>
      <AgentTraceChip icon={<IconEdit />}>2 files edited</AgentTraceChip>
      <AgentTraceChip
        icon={<span className="inline-flex size-3 *:size-full">{reviewerAvatar}</span>}
      >
        Reviewer
      </AgentTraceChip>
    </AgentTraceChips>
  );
}

function ReviewerConversation({ live = false }: { live?: boolean }) {
  return (
    <AgentTraceConversation aria-label="Conversation between Lead and Reviewer">
      <AgentTraceMessage author="Lead" avatar={leadAvatar} meta="asked · 10:42">
        <p>
          Can you check whether the projection still orders delegated replies after the tool steps
          they belong to? Focus on <code className="font-mono text-xs">thread-projection.ts</code>.
        </p>
      </AgentTraceMessage>
      <AgentTraceMessage author="Reviewer" avatar={reviewerAvatar} meta="asked Dev">
        <p>Do replays still go through the projector on reconnect?</p>
      </AgentTraceMessage>
      <AgentTraceMessage author="Dev" avatar={devAvatar} meta="answered Reviewer · 9s">
        <p>
          Yes, every event is replayed in sequence order, so the fix only has to hold in the
          projector.
        </p>
      </AgentTraceMessage>
      <AgentTraceMessage
        author="Reviewer"
        avatar={reviewerAvatar}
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
      <AgentTraceStep icon={<IconReasoning />} title="Thought" meta="4s">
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
              <IconCheck
                aria-hidden="true"
                className="size-4 shrink-0 text-diff-added-foreground"
              />
              {task}
            </li>
          ))}
        </ul>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconSearch />} title="Searched the code" meta="3 matches">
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
            <AgentTraceCode key={file} icon={<IconFile />}>
              {file}
            </AgentTraceCode>
          ))}
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep
        avatar={reviewerAvatar}
        title={<>Talked to Reviewer</>}
        meta="2 messages · 38s"
        collapsible
        defaultOpen
      >
        <ReviewerConversation />
      </AgentTraceStep>
      <AgentTraceStep icon={<IconEdit />} title="Edited thread-projection.ts" meta="0.3s" />
      <AgentTraceStep icon={<IconEdit />} title="Edited thread-projection.test.ts" meta="0.2s" />
      <AgentTraceStep icon={<IconGauge />} title="Raised effort to high" meta="Auto">
        <AgentTraceThought>
          The failing case depends on event timing; a deeper pass is worth it.
        </AgentTraceThought>
      </AgentTraceStep>
      <AgentTraceStep
        icon={<IconTerminal />}
        status="failed"
        title="Ran the projection tests"
        meta="exit 1 · 2.4s"
      >
        <AgentTraceCodes>
          <AgentTraceCode>bun test thread-projection</AgentTraceCode>
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconEdit />} title="Edited thread-projection.ts" meta="0.1s" />
      <AgentTraceStep
        icon={<IconTerminal />}
        title="Ran the projection tests again"
        meta="exit 0 · 2.1s"
      >
        <AgentTraceCodes>
          <AgentTraceCode>bun test thread-projection</AgentTraceCode>
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconGuardrail />} title="You approved a command" meta="after 6s">
        <AgentTraceCodes>
          <AgentTraceCode>
            git commit -m "fix(thread): keep late replies in the open turn"
          </AgentTraceCode>
        </AgentTraceCodes>
      </AgentTraceStep>
      <AgentTraceStep icon={<IconDone />} title="Done" meta="1m 12s" />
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
        <AgentTraceAgent avatar={leadAvatar}>Lead</AgentTraceAgent>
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

export const Actions: Story = {
  render: () => (
    <AgentTrace>
      <AgentTraceTrigger>
        <span>Worked for 12s</span>
      </AgentTraceTrigger>
      <AgentTraceContent>
        <AgentTraceSteps>
          <AgentTraceStep
            icon={<IconReasoning />}
            title="Thought"
            summary="The matcher drops trailing slashes before comparing routes, so /a/ never matches /a."
            collapsible
          >
            <AgentTraceThought>
              The matcher drops trailing slashes before comparing routes, so /a/ never matches /a.
            </AgentTraceThought>
          </AgentTraceStep>
          <AgentTraceStep
            icon={<IconTerminal />}
            title="Ran a command"
            summary="bun test thread-projection --filter matcher"
            collapsible
          >
            <AgentTraceDetails>
              <AgentTraceField label="Command">
                <AgentTraceOutput>bun test thread-projection --filter matcher</AgentTraceOutput>
              </AgentTraceField>
              <AgentTraceField label="Output">
                <AgentTraceOutput>(Bash completed with no output)</AgentTraceOutput>
              </AgentTraceField>
            </AgentTraceDetails>
          </AgentTraceStep>
          <AgentTraceStep
            icon={<IconChat />}
            title="Messaged Reviewer"
            summary="Can you review the matcher fix before I open the pull request?"
            collapsible
          >
            <AgentTraceDetails>
              <AgentTraceField label="To">Reviewer</AgentTraceField>
              <AgentTraceField label="Message">
                Can you review the matcher fix before I open the pull request?
              </AgentTraceField>
            </AgentTraceDetails>
          </AgentTraceStep>
        </AgentTraceSteps>
      </AgentTraceContent>
    </AgentTrace>
  ),
  play: async ({ canvas }) => {
    const trigger = canvas.getByRole("button", { name: /Worked for 12s/ });
    await userEvent.click(trigger);

    const command = canvas.getByRole("button", { name: /Ran a command/ });
    const message = canvas.getByRole("button", { name: /Messaged Reviewer/ });
    await expect(command).toHaveAttribute("aria-expanded", "false");
    await expect(message).toHaveAttribute("aria-expanded", "false");

    await userEvent.click(command);
    await userEvent.click(message);
    await expect(command).toHaveAttribute("aria-expanded", "true");
    await expect(message).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => expect(canvas.getByText("(Bash completed with no output)")).toBeVisible());
    await expect(
      canvas.getByText("bun test thread-projection --filter matcher", {
        selector: "[data-slot=agent-trace-step-summary]",
      }),
    ).not.toBeVisible();

    await userEvent.click(command);
    await expect(command).toHaveAttribute("aria-expanded", "false");
    await expect(message).toHaveAttribute("aria-expanded", "true");
  },
};

function ThinkingBubble({ answer }: { answer?: string }) {
  return (
    <AgentTrace>
      <AgentTraceTrigger>{answer ? "Thought for 48s" : "Thinking"}</AgentTraceTrigger>
      <Bubble variant="muted">
        <BubbleContent>
          <AgentTraceInset divided={answer !== undefined}>
            <AgentTraceThought>The page paints before anything reads the theme.</AgentTraceThought>
            <AgentTraceGroup
              icon={<IconChecklist />}
              title="Edited 1 file, ran 1 command"
              failed={1}
            >
              <AgentTraceSteps>
                <AgentTraceStep icon={<IconEdit />} title="Edited theme.ts" />
                <AgentTraceStep
                  icon={<IconTerminal />}
                  status="failed"
                  title="Ran a command"
                  summary="bun test theme"
                />
              </AgentTraceSteps>
            </AgentTraceGroup>
          </AgentTraceInset>
          {answer ?? <AgentTraceTyping>Lead is working</AgentTraceTyping>}
        </BubbleContent>
      </Bubble>
    </AgentTrace>
  );
}

export const Thinking: Story = {
  render: () => (
    <div className="grid gap-6">
      <ThinkingBubble />
      <AgentTraceTyping still>Lead is waiting for your approval</AgentTraceTyping>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Lead is working")).toBeInTheDocument();
    const trigger = canvas.getByRole("button", { name: "Thinking" });
    await userEvent.click(trigger);
    await expect(canvas.getByRole("region", { name: "Thinking" })).toBeVisible();

    const tools = canvas.getByRole("button", { name: /Edited 1 file, ran 1 command.*1 failed/ });
    await expect(tools).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(tools);
    await waitFor(() => expect(canvas.getByText("bun test theme")).toBeVisible());

    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("region", { name: "Thinking" })).toBeNull();
  },
};

export const Answered: Story = {
  render: () => <ThinkingBubble answer="Found it: the theme is applied after the first paint." />,
  play: async ({ canvas }) => {
    const answer = canvas.getByText(/^Found it/);
    await userEvent.click(canvas.getByRole("button", { name: "Thought for 48s" }));
    await waitFor(() => expect(canvas.getByText(/^The page paints/)).toBeVisible());
    await expect(answer).toBeVisible();
  },
};

const activities = [
  "Thinking",
  "Searching for settled",
  "Reading thread-projection.ts",
  "Waiting for Reviewer",
  "Editing thread-projection.ts",
  "Running bun test",
  "Waiting for your approval",
];

const finalOutput = "Fixed: late replies now stay in the open turn, and the projection tests pass.";

type LiveStepProps = Pick<ComponentProps<typeof AgentTraceStep>, "icon" | "avatar" | "children"> & {
  position: number;
  index: number;
  title: string;
  meta: string;
  waiting?: boolean;
  sent?: string;
};

function LiveStep({
  position,
  index,
  title,
  meta,
  waiting = false,
  sent,
  avatar,
  ...step
}: LiveStepProps) {
  if (position > index) return null;
  const active = position === index;

  return (
    <>
      <AgentTraceStep
        {...step}
        avatar={avatar}
        status={active ? (waiting ? "waiting" : "active") : "complete"}
        title={active ? activities[position] : title}
        meta={active ? undefined : meta}
        collapsible={avatar != null}
        defaultOpen
      />
      {sent && !active ? (
        <AgentTraceStep icon={<IconChat />} title="Sent you a message" meta={sent} />
      ) : null}
    </>
  );
}

function LiveSteps({ index }: { index: number }) {
  return (
    <>
      <LiveStep
        position={0}
        index={index}
        icon={<IconReasoning />}
        title="Thought"
        meta="4s"
        sent="shown above"
      >
        <AgentTraceThought>
          The flaky test fails only when a delegated reply streams after the tool step settles.
        </AgentTraceThought>
      </LiveStep>
      <LiveStep
        position={1}
        index={index}
        icon={<IconSearch />}
        title="Searched the code"
        meta="3 matches"
      >
        <AgentTraceCodes>
          <AgentTraceCode>settled</AgentTraceCode>
        </AgentTraceCodes>
      </LiveStep>
      <LiveStep
        position={2}
        index={index}
        icon={<IconFile />}
        title="Read thread-projection.ts"
        meta="0.2s"
      />
      <LiveStep
        position={3}
        index={index}
        avatar={reviewerAvatar}
        title="Talked to Reviewer"
        meta="2 messages · 38s"
        sent="shown above"
      >
        <ReviewerConversation live={index === 3} />
      </LiveStep>
      <LiveStep
        position={4}
        index={index}
        icon={<IconEdit />}
        title="Edited thread-projection.ts"
        meta="0.3s"
      />
      <LiveStep
        position={5}
        index={index}
        icon={<IconTerminal />}
        title="Ran the projection tests"
        meta="exit 0 · 2.1s"
      >
        <AgentTraceCodes>
          <AgentTraceCode>bun test thread-projection</AgentTraceCode>
        </AgentTraceCodes>
      </LiveStep>
      <LiveStep
        position={6}
        index={index}
        icon={<IconGuardrail />}
        title="You approved a command"
        meta="after 6s"
        waiting
        sent="final output, below"
      >
        <AgentTraceCodes>
          <AgentTraceCode>
            git commit -m "fix(thread): keep late replies in the open turn"
          </AgentTraceCode>
        </AgentTraceCodes>
      </LiveStep>
    </>
  );
}

function SentMessages({ run, texts, label }: { run: number; texts: string[]; label: string }) {
  if (!texts.length) return null;

  return (
    <Message aria-label={label}>
      <MessageAvatar className="size-8">
        <span className="flex size-8 *:size-full">{leadAvatar}</span>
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
  const done = index >= activities.length;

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

  const current = activities[index];
  const waiting = index === activities.length - 1;

  const midThought = [
    ...(index > 0
      ? ["On it: I'll find where late replies split the turn, check with Reviewer, then fix it."]
      : []),
    ...(index > 3
      ? [
          "Reviewer confirmed the cause: a reply after the tool step lands in a new turn. Fixing it now.",
        ]
      : []),
  ];

  const phrase = `${phrases[(index * 7 + idle + 3) % phrases.length]}…`;

  return (
    <div className="grid gap-6">
      <SentMessages run={run} texts={midThought} label="Messages Lead sent while working" />
      <AgentTrace defaultOpen>
        <AgentTraceTrigger>
          <AgentTraceSwap value={done ? "done" : waiting ? "waiting" : "working"}>
            {done ? (
              <>
                <AgentTraceAgent avatar={leadAvatar}>Lead</AgentTraceAgent>
                <span>worked for {clock(seconds)}</span>
                <AgentTraceChips>
                  <AgentTraceChip icon={<IconTerminal />}>1 command</AgentTraceChip>
                  <AgentTraceChip icon={<IconEdit />}>1 file edited</AgentTraceChip>
                  <AgentTraceChip
                    icon={<span className="inline-flex size-3 *:size-full">{reviewerAvatar}</span>}
                  >
                    Reviewer
                  </AgentTraceChip>
                </AgentTraceChips>
              </>
            ) : waiting ? (
              <AgentTraceOutcome tone="waiting" icon={<IconGuardrail aria-hidden="true" />}>
                Waiting for your approval
              </AgentTraceOutcome>
            ) : (
              <>
                <CookingStatus phrase={phrase} agent="Lead" />
                <AgentTraceDetail>{clock(seconds)}</AgentTraceDetail>
                <AgentTraceDetail>{current}</AgentTraceDetail>
              </>
            )}
          </AgentTraceSwap>
        </AgentTraceTrigger>
        <AgentTraceContent>
          <AgentTraceSteps>
            <LiveSteps key={run} index={index} />
            {done ? (
              <AgentTraceStep
                key={`${run}-done`}
                icon={<IconDone />}
                title="Done"
                meta={clock(seconds)}
              />
            ) : null}
          </AgentTraceSteps>
        </AgentTraceContent>
      </AgentTrace>
      <SentMessages run={run} texts={done ? [finalOutput] : []} label="Lead's final output" />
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
        <IconRegenerate data-icon="inline-start" />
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
                <span className="inline-flex size-3.5 *:size-full">{reviewerAvatar}</span>
                Reviewer
              </span>
            </AgentTraceDetail>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Waiting for approval">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceOutcome tone="waiting" icon={<IconGuardrail aria-hidden="true" />}>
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
            <AgentTraceAgent avatar={leadAvatar}>Lead</AgentTraceAgent>
            <span>worked for 1m 12s</span>
            <Chips />
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Thought only, no tools">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={devAvatar}>Dev</AgentTraceAgent>
            <span>thought for 6s</span>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Failed">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={leadAvatar}>Lead</AgentTraceAgent>
            <AgentTraceOutcome tone="failed" icon={<IconWarning aria-hidden="true" />}>
              failed after 24s
            </AgentTraceOutcome>
            <AgentTraceChips>
              <AgentTraceChip icon={<IconTerminal />}>2 commands</AgentTraceChip>
            </AgentTraceChips>
          </AgentTraceTrigger>
        </AgentTrace>
      </Line>
      <Line label="Stopped">
        <AgentTrace>
          <AgentTraceTrigger>
            <AgentTraceAgent avatar={leadAvatar}>Lead</AgentTraceAgent>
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
        <AgentTraceAgent avatar={leadAvatar}>Lead</AgentTraceAgent>
        <span>worked for 41s</span>
        <AgentTraceChips>
          <AgentTraceChip
            icon={<span className="inline-flex size-3 *:size-full">{reviewerAvatar}</span>}
          >
            Reviewer
          </AgentTraceChip>
          <AgentTraceChip
            icon={<span className="inline-flex size-3 *:size-full">{devAvatar}</span>}
          >
            Dev
          </AgentTraceChip>
        </AgentTraceChips>
      </AgentTraceTrigger>
      <AgentTraceContent>
        <AgentTraceSteps>
          <AgentTraceStep icon={<IconReasoning />} title="Thought" meta="2s">
            <AgentTraceThought>
              Reviewer knows the projection best; ask before editing it.
            </AgentTraceThought>
          </AgentTraceStep>
          <AgentTraceStep
            avatar={reviewerAvatar}
            title="Talked to Reviewer"
            meta="2 messages · 38s"
            collapsible
            defaultOpen
          >
            <ReviewerConversation />
          </AgentTraceStep>
          <AgentTraceStep
            icon={<IconUsers />}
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
          <AgentTraceStep icon={<IconProgress />} status="pending" title="Summarize for you" />
        </AgentTraceSteps>
      </AgentTraceContent>
    </AgentTrace>
  ),
};

export const StepKinds: Story = {
  render: () => (
    <div className="grid gap-x-10 gap-y-4 sm:grid-cols-2">
      <AgentTraceSteps>
        <AgentTraceStep icon={<IconReasoning />} title="Thought" meta="reasoning · 4s" />
        <AgentTraceStep icon={<IconChat />} title="Said" meta="narration between tools" />
        <AgentTraceStep icon={<IconChecklist />} title="Planned 3 tasks" meta="1 of 3 done" />
        <AgentTraceStep icon={<IconSearch />} title="Searched the code" meta="grep · glob" />
        <AgentTraceStep icon={<IconBrowse />} title="Searched the web" meta="4 sources" />
        <AgentTraceStep icon={<IconFile />} title="Read a file" meta="0.2s" />
        <AgentTraceStep icon={<IconFolderOpen />} title="Explored 6 files" meta="grouped reads" />
        <AgentTraceStep icon={<IconEdit />} title="Edited a file" meta="0.3s" />
        <AgentTraceStep icon={<IconFileEdit />} title="Created a file" meta="0.2s" />
      </AgentTraceSteps>
      <AgentTraceSteps>
        <AgentTraceStep icon={<IconTerminal />} title="Ran a command" meta="exit 0 · 2.1s" />
        <AgentTraceStep icon={<IconAi />} title="Used a skill" meta="ce-debug" />
        <AgentTraceStep icon={<IconGauge />} title="Changed effort" meta="medium → high" />
        <AgentTraceStep icon={<IconUsers />} title="Delegated a mission" meta="subagent" />
        <AgentTraceStep
          icon={<IconGuardrail />}
          title="Waiting for your approval"
          status="waiting"
        />
        <AgentTraceStep icon={<IconTerminal />} title="Running a command" status="active" />
        <AgentTraceStep
          icon={<IconWarning />}
          title="Failed to run a command"
          meta="exit 1"
          status="failed"
        />
        <AgentTraceStep icon={<IconProgress />} title="Not started" status="pending" />
        <AgentTraceStep icon={<IconDone />} title="Done" meta="1m 12s" />
        <AgentTraceStep
          avatar={reviewerAvatar}
          title="Talked to Reviewer"
          meta="avatar replaces the icon"
        />
      </AgentTraceSteps>
    </div>
  ),
};
