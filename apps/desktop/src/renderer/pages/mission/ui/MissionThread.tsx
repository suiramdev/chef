import { IconCircleInfo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCircleInfo";
import { IconExclamationTriangle } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconExclamationTriangle";
import {
  type AgentAvatarId,
  type AgentReference,
  botAvailableIn,
  type Bot,
  nameList,
  piAvatar,
  type Recipient,
  replyExcerptLimit,
  sameAuthor,
  threadApprovalMode,
  type MessageImage,
  type Project,
  type Mission,
} from "@chef/domain";
import {
  AgentActivity,
  type AgentActivityContentType,
  type AgentActivityItem,
} from "@chef/ui/agentui/agent-activity";
import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { StreamingResponse } from "@chef/ui/agentui/streaming-response";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { ComposerControlSeparator } from "@chef/ui/components/composer";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import { Effect, Match } from "effect";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { toast } from "sonner";

import { TeaserFruit } from "../../../features/fruit-easter-egg";
import {
  harnessName,
  hasTraits,
  ModelSelector,
  supportedTraits,
  TraitsControl,
  useAccountModels,
  type ModelTraits,
} from "../../../features/select-model";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ellipsize } from "../../../shared/lib/ellipsize";
import { engineSupports, type EngineAccount } from "../../../shared/lib/engine-capabilities";
import { AgentAvatar, AgentAvatarBadge, botAvatarById } from "../../../shared/ui/agent-avatar";
import { ResponseMarkdown } from "../../../shared/ui/markdown";
import {
  emptyComposerValue,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  messageMention,
  sentMention,
  withoutMention,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { useCookingPhrase } from "../model/cooking-phrases";
import { effortStepText } from "../model/effort-step";
import { promptDelivery } from "../model/prompt-delivery";
import {
  availableRecipients,
  mentionedRecipients,
  messageRecipients,
  recipientKey,
  recipientNames,
  replyRecipients,
} from "../model/recipients";
import { rewindBlocker } from "../model/rewind";
import type {
  ThreadMessage,
  ThreadNotice,
  Delegation,
  EffortChange,
  PrimaryActivity,
  ThreadProjection,
} from "../model/thread-projection";
import type { ThreadState } from "../model/use-thread";
import { ApprovalRequest } from "./ApprovalRequest";
import { CookingPan } from "./CookingPan";
import { MessageActions } from "./MessageActions";
import { MessageAttachments, useResponseImages } from "./MessageAttachments";
import { QueuedPrompts, steerUnsupported } from "./QueuedPrompts";
import { RecipientPicker } from "./RecipientPicker";
import { delegationEntryId, RunningSubagents } from "./RunningSubagents";
import { Message } from "./thread-transcript";
import { UserMessageText } from "./UserMessageText";

export const statusLabels = {
  idle: "No active agent Run",
  preparing: "Preparing project context…",
  running: "Agent responding…",
  "awaiting-approval": "Waiting for your approval",
  completed: "Response complete",
  failed: "Agent failed",
  cancelled: "Agent stopped",
  interrupted: "Agent interrupted",
};

const delegationStatusLabels: Record<Delegation["status"], string> = {
  preparing: "Starting",
  running: "Running",
  "awaiting-approval": "Waiting for your approval",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Interrupted",
};

const isActive = (status: Delegation["status"] | "idle") =>
  ["preparing", "running", "awaiting-approval"].includes(status);

function restoredPrompt(
  message: ThreadMessage,
  repositories: Project["repositories"],
): ComposerEditorValue {
  const restored = (message.context?.mentions ?? []).flatMap(({ start, end, target }) =>
    start < end && end <= message.text.length
      ? [
          {
            target,
            item: {
              start,
              end,
              mention: sentMention(target, message.text.slice(start, end), repositories),
            },
          },
        ]
      : [],
  );

  return restored.reduce<ComposerEditorValue>(
    (value, { target, item }) =>
      target.type === "attachment" ? withoutMention(value, item.mention.key) : value,
    { text: message.text, mentions: restored.map(({ item }) => item) },
  );
}

function effortItem(id: string, change: EffortChange): AgentActivityItem {
  return {
    id,
    type: "text",
    content: (
      <div className="space-y-0.5">
        <p className="text-xs font-medium">Effort</p>
        <p className="break-words">{effortStepText(change)}</p>
      </div>
    ),
  };
}

const noActivityItems: AgentActivityItem[] = [];

// SAFETY: a collapsed activity renders no rows, so its items are built only once it has been opened.
function useOpenedOnce() {
  const [opened, setOpened] = useState(false);
  const onOpenChange = useCallback((open: boolean) => {
    if (open) setOpened(true);
  }, []);

  return [opened, onOpenChange] as const;
}

type ConsultDelegation = Delegation & { consult: NonNullable<Delegation["consult"]> };

type AgentIdentity = { readonly name: string; readonly avatar: AgentAvatarId };

type Identify = (agent: AgentReference) => AgentIdentity;

const isConsult = (delegation: Delegation): delegation is ConsultDelegation =>
  delegation.consult !== null;

// SAFETY: the default agent is named like its bubbles (the harness name), so the status line and the conversation agree with the rest of the thread.
function useIdentify(
  agentLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): Identify {
  return useCallback(
    (agent) =>
      agent.botId === null
        ? { name: agentLabel, avatar: piAvatar }
        : { name: agent.name, avatar: botAvatarById(bots, agent.botId) },
    [agentLabel, bots],
  );
}

// SAFETY: reuses the agent's avatar wherever its name is shown inline, so the agent is recognizable at a glance.
function AgentName({ agent }: { agent: AgentIdentity }) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <AgentAvatar avatar={agent.avatar} className="size-3.5 shrink-0 self-center" />
      {agent.name}
    </span>
  );
}

// SAFETY: one sentence per state, written whole so it reads naturally; the agent that was contacted is always named.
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

const ConversationMessage = memo(function ConversationMessage({
  speaker,
  text,
  live,
}: {
  speaker: AgentIdentity;
  text: string;
  live: boolean;
}) {
  return (
    <Message
      from="assistant"
      label={speaker.name}
      embedded
      author={{
        name: speaker.name,
        avatar: <AgentAvatarBadge avatar={speaker.avatar} className="size-8" />,
      }}
    >
      <StreamingResponse
        status={live ? "streaming" : "complete"}
        announce={false}
        showActions={false}
      >
        {text ? (
          <ResponseMarkdown text={text} streaming={live} />
        ) : (
          <p className="text-muted-foreground">No response text was returned.</p>
        )}
      </StreamingResponse>
    </Message>
  );
});

const roundsOf = (delegation: ConsultDelegation): ConsultDelegation[] => [
  delegation,
  ...delegation.rounds.filter(isConsult),
];

// SAFETY: the conversation's state is its latest ask, so a later ask still running keeps the whole fold working.
const conversationStatus = (delegation: ConsultDelegation) => roundsOf(delegation).at(-1)!.status;

function conversationItems(
  delegation: ConsultDelegation,
  identify: Identify,
  agentLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentActivityItem[] {
  return roundsOf(delegation).flatMap((round) => roundItems(round, identify, agentLabel, bots));
}

function roundItems(
  delegation: ConsultDelegation,
  identify: Identify,
  agentLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentActivityItem[] {
  const active = isActive(delegation.status);
  const items: AgentActivityItem[] = [
    {
      id: `${delegation.id}-question`,
      type: "text",
      content: (
        <ConversationMessage
          speaker={identify(delegation.consult.requestedBy)}
          text={delegation.mission}
          live={false}
        />
      ),
    },
    ...delegation.exchanges.filter(isConsult).map((exchange): AgentActivityItem => ({
      id: exchange.id,
      type: "text",
      content: (
        <AgentConversation delegation={exchange} agentLabel={agentLabel} bots={bots} nested />
      ),
    })),
  ];

  // SAFETY: like an agent bubble in the thread, the answer appears once text arrives; until then the status line says the agent is still working.
  if (delegation.text || delegation.status === "completed")
    items.push({
      id: `${delegation.id}-answer`,
      type: "text",
      content: (
        <ConversationMessage
          speaker={identify(delegation.consult.agent)}
          text={delegation.text}
          live={active}
        />
      ),
    });

  return items;
}

function delegationItems(delegation: Delegation): AgentActivityItem[] {
  const items: AgentActivityItem[] = [
    {
      id: `${delegation.id}-mission`,
      type: "text",
      content: (
        <div className="space-y-2">
          <p className="whitespace-pre-wrap break-words">{delegation.mission}</p>
          <p>{`Tools: ${delegation.tools.join(", ")}`}</p>
        </div>
      ),
    },
    ...delegation.efforts.map((change, index) =>
      effortItem(`${delegation.id}-effort-${index}`, change),
    ),
  ];

  if (delegation.text)
    items.push({
      id: `${delegation.id}-output`,
      type: "text",
      content: <ResponseMarkdown text={delegation.text} />,
    });

  return items;
}

const noRepositories: Project["repositories"] = [];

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

// SAFETY: one agent contacting another reads as a status line naming both; opening it shows their exchange as chat bubbles, with any agent the contacted one asked in turn folded the same way, in the order it happened.
const AgentConversation = memo(function AgentConversation({
  delegation,
  agentLabel,
  bots,
  nested = false,
}: {
  delegation: ConsultDelegation;
  agentLabel: string;
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>;
  nested?: boolean;
}) {
  const identify = useIdentify(agentLabel, bots);
  const requesterIdentity = identify(delegation.consult.requestedBy);
  const agentIdentity = identify(delegation.consult.agent);
  const requester = requesterIdentity.name;
  const agent = agentIdentity.name;
  const rounds = roundsOf(delegation);
  const latest = rounds.at(-1)!;
  const status = conversationStatus(delegation);
  const active = isActive(status);
  const working = active ? activeHandOff(latest) : undefined;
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

  const [opened, onOpenChange] = useOpenedOnce();
  const items = opened
    ? conversationItems(delegation, identify, agentLabel, bots)
    : noActivityItems;

  return (
    <section
      aria-label={`Conversation between ${requester} and ${agent}`}
      className={`${nested ? "" : "offscreen-entry "}min-w-0`}
    >
      <AgentActivity
        items={items}
        contentType="text"
        status={active ? "working" : "complete"}
        expandWhileWorking={false}
        onOpenChange={onOpenChange}
        maxHeight={Number.POSITIVE_INFINITY}
        activeLabel={line}
        summary={line}
        contentClassName="space-y-4 py-3"
      />
      <RunFailure delegation={latest} summary={null} detailsLabel={`Error details for ${agent}`} />
    </section>
  );
});

const DelegatedRun = memo(function DelegatedRun({ delegation }: { delegation: Delegation }) {
  const label = `Delegated mission · ${delegationStatusLabels[delegation.status]}`;
  const [opened, onOpenChange] = useOpenedOnce();
  const items = opened ? delegationItems(delegation) : noActivityItems;

  return (
    <section
      id={delegationEntryId(delegation.id)}
      tabIndex={-1}
      aria-label="Delegated mission"
      className="offscreen-entry min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <AgentActivity
        items={items}
        contentType="text"
        status={isActive(delegation.status) ? "working" : "complete"}
        expandWhileWorking={false}
        onOpenChange={onOpenChange}
        activeLabel={label}
        summary={label}
      />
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

const PrimaryRunActivity = memo(function PrimaryRunActivity({
  activity,
  bots,
}: {
  activity: PrimaryActivity;
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>;
}) {
  const agent = activity.agent
    ? {
        name: activity.agent.name,
        avatar:
          activity.agent.botId === null ? piAvatar : botAvatarById(bots, activity.agent.botId),
      }
    : null;

  const active =
    !activity.settled && ["preparing", "running", "awaiting-approval"].includes(activity.status);

  const phrase = useCookingPhrase(activity.runId, active, activity.steps.length);
  const working = activity.tools.length === 0 ? "Thought process" : "Work log";

  const summary = agent ? (
    <span className="inline-flex items-baseline gap-1">
      <AgentName agent={agent} /> · {working}
    </span>
  ) : (
    working
  );

  const [opened, onOpenChange] = useOpenedOnce();
  const items = opened ? primaryActivityItems(activity, active) : noActivityItems;

  return (
    <section
      aria-label={agent ? `${agent.name} activity` : "Agent activity"}
      className="offscreen-entry min-w-0"
    >
      <AgentActivity
        items={items}
        contentType={primaryActivityContent(activity)}
        status={active ? "working" : "complete"}
        expandWhileWorking={false}
        onOpenChange={onOpenChange}
        maxHeight={208}
        activeLabel={statusLabels["awaiting-approval"]}
        renderWorkingStatus={
          activity.status === "awaiting-approval"
            ? undefined
            : () => (
                <span className="inline-flex items-center gap-1.5">
                  <CookingPan className="text-muted-foreground" />
                  <span
                    key={phrase}
                    aria-hidden="true"
                    className="inline-flex transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity"
                  >
                    <ThinkingShimmer>{phrase}</ThinkingShimmer>
                  </span>
                  <span className="sr-only">{agent?.name ?? "Agent"} working</span>
                </span>
              )
        }
        summary={summary}
      />
    </section>
  );
});

function primaryActivityContent(activity: PrimaryActivity): AgentActivityContentType {
  const tools = activity.steps.filter((step) => step.kind === "tool").length;

  return tools === activity.steps.length ? "step" : tools === 0 ? "text" : "mixed";
}

function primaryActivityItems(activity: PrimaryActivity, active: boolean): AgentActivityItem[] {
  const tools = new Map(activity.tools.map((tool) => [tool.callId, tool]));

  return activity.steps.flatMap((step): AgentActivityItem[] => {
    if (step.kind === "narration")
      return [
        {
          id: step.id,
          type: "text",
          content: <ResponseMarkdown text={step.text} />,
        },
      ];

    if (step.kind === "thinking")
      return [
        {
          id: step.id,
          type: "text",
          content: (
            <div className="space-y-0.5">
              <p className="text-xs font-medium">Thinking</p>
              <p className="whitespace-pre-wrap break-words italic">{step.text}</p>
            </div>
          ),
        },
      ];

    if (step.kind === "effort") return [effortItem(step.id, step)];

    const tool = tools.get(step.callId);

    if (!tool) return [];

    const terminal = tool.status === "completed" || tool.status === "failed";
    const label = terminal
      ? tool.status === "failed"
        ? "Failed"
        : "Completed"
      : Match.value(activity.status).pipe(
          Match.when("cancelled", () => "Stopped"),
          Match.when("interrupted", () => "Interrupted"),
          Match.whenOr("failed", "completed", () => "Result unavailable"),
          Match.orElse(() =>
            tool.awaitingApproval
              ? "Waiting for your approval"
              : tool.status === "pending"
                ? "Receiving input"
                : "Running",
          ),
        );

    const detail = [
      tool.operation.command,
      tool.operation.path,
      tool.operation.pattern ? `Search: ${tool.operation.pattern}` : undefined,
    ]
      .filter(Boolean)
      .join("\n");

    return [
      {
        id: tool.callId,
        type: "step",
        status:
          tool.status === "completed" ? "complete" : active && !terminal ? "active" : "pending",
        label: (
          <div className="min-w-0">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="break-words">{tool.toolName}</span>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                {tool.status === "failed" && (
                  <IconExclamationTriangle aria-hidden="true" className="size-3.5" />
                )}
                {label}
              </span>
            </span>
            {detail && (
              <p className="font-mono text-xs whitespace-pre-wrap break-words text-muted-foreground">
                {detail}
              </p>
            )}
          </div>
        ),
      },
    ];
  });
}

function AssistantMarkdown({
  missionId,
  images,
  text,
  streaming,
}: {
  missionId: string;
  images: ReadonlyArray<MessageImage>;
  text: string;
  streaming: boolean;
}) {
  const renderImage = useResponseImages(missionId, images);

  return <ResponseMarkdown text={text} streaming={streaming} renderImage={renderImage} />;
}

const TranscriptNotice = memo(function TranscriptNotice({ notice }: { notice: ThreadNotice }) {
  return (
    <Alert variant={notice.level === "error" ? "destructive" : "default"}>
      {notice.level === "info" ? (
        <IconCircleInfo aria-hidden="true" />
      ) : (
        <IconExclamationTriangle aria-hidden="true" />
      )}
      <AlertDescription>
        <p className="whitespace-pre-wrap break-words">{notice.text}</p>
      </AlertDescription>
    </Alert>
  );
});

// SAFETY: props stay identical for a settled message, so a streaming thread re-renders only the message that is still growing.
function authorAvatar(
  author: ThreadMessage["author"],
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentAvatarId | null {
  if (author.type === "pi") return piAvatar;
  if (author.type === "person") return null;

  return botAvatarById(bots, author.botId);
}

function recipientsOf(
  message: ThreadMessage,
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>,
): AgentIdentity[] | null {
  if (message.role !== "user") return null;
  const recipients = messageRecipients(message.context);

  if (!recipients.some((recipient) => recipient.type === "bot")) return null;
  const names = recipientNames(recipients, bots);

  return recipients.map((recipient, index) => ({
    name: names[index]!,
    avatar: recipient.type === "pi" ? piAvatar : botAvatarById(bots, recipient.botId),
  }));
}

function RecipientsLabel({ recipients }: { recipients: ReadonlyArray<AgentIdentity> }) {
  return (
    <p
      data-slot="message-recipients"
      aria-label={`To ${nameList(recipients.map((recipient) => recipient.name))}`}
      className="flex flex-wrap items-baseline gap-x-1 text-xs text-muted-foreground"
    >
      To
      {recipients.map((recipient, index) => (
        <Fragment key={index}>
          {index > 0 && (index === recipients.length - 1 ? " and " : ", ")}
          <AgentName agent={recipient} />
        </Fragment>
      ))}
    </p>
  );
}

const TranscriptMessage = memo(function TranscriptMessage({
  message,
  missionId,
  label,
  showAuthor,
  continued,
  avatar,
  bots,
  live,
  streaming,
  repositories,
  rewindBlocked,
  onReply,
  onRewind,
}: {
  message: ThreadMessage;
  missionId: string;
  label: string;
  showAuthor: boolean;
  continued: boolean;
  avatar: AgentAvatarId | null;
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>;
  live: boolean;
  streaming: boolean;
  repositories: Project["repositories"];
  rewindBlocked: string | null;
  onReply(message: ThreadMessage): void;
  onRewind(message: ThreadMessage): Promise<boolean>;
}) {
  const recipients = useMemo(() => recipientsOf(message, bots), [message, bots]);

  return (
    <Message
      from={message.role}
      label={label}
      author={
        showAuthor
          ? {
              name: label,
              continued,
              avatar: avatar ? (
                <AgentAvatarBadge avatar={avatar} className="size-8" />
              ) : (
                <span className="grid size-6 place-items-center rounded-full bg-muted text-muted-foreground">
                  <span className="text-xs font-semibold">{label.slice(0, 1).toUpperCase()}</span>
                </span>
              ),
            }
          : undefined
      }
      context={
        <>
          {recipients && <RecipientsLabel recipients={recipients} />}
          {message.context && (
            <MessageAttachments missionId={missionId} attachments={message.context.attachments} />
          )}
        </>
      }
      actions={
        message.role === "assistant" && live ? null : (
          <MessageActions
            text={message.text}
            createdAt={message.createdAt}
            align={message.role === "user" ? "end" : "start"}
            onReply={message.text.trim() ? () => onReply(message) : undefined}
            rewind={{
              role: message.role,
              disabledReason: rewindBlocked,
              onRewind: () => onRewind(message),
            }}
          />
        )
      }
    >
      {message.role === "assistant" ? (
        <StreamingResponse
          status={message.responseError ? "error" : live ? "streaming" : "complete"}
          announce={false}
          showActions={false}
        >
          <AssistantMarkdown
            missionId={missionId}
            images={message.images}
            text={message.text}
            streaming={streaming}
          />
          {!message.text && (
            <p className="text-muted-foreground">
              {live ? (
                <ThinkingShimmer>Waiting for the agent…</ThinkingShimmer>
              ) : (
                "No response text was returned."
              )}
            </p>
          )}
        </StreamingResponse>
      ) : (
        <UserMessageText
          missionId={missionId}
          attachments={message.context?.attachments ?? []}
          text={message.text}
          mentions={message.context?.mentions ?? []}
          repositories={repositories}
        />
      )}
    </Message>
  );
});

const ThreadTranscript = memo(function ThreadTranscript({
  mission,
  threadId,
  project,
  thread,
  active,
  connectionLost,
  pullRequests,
  account,
  bots,
  onReply,
  onRewind,
  onFollowChange,
  viewportRef,
}: {
  bots: ReadonlyArray<Pick<Bot, "id" | "name" | "avatar">>;
  mission: Mission;
  threadId: string;
  project: Project | null;
  thread: ThreadState;
  active: boolean;
  connectionLost: boolean;
  pullRequests?: ReactNode;
  account: EngineAccount | undefined;
  onReply(message: ThreadMessage): void;
  onRewind(message: ThreadMessage): Promise<boolean>;
  onFollowChange(following: boolean): void;
  viewportRef: RefObject<HTMLElement | null>;
}) {
  const agentLabel = mission.harnessId ? harnessName(mission.harnessId) : "Agent";
  const authorLabel = (message: ThreadMessage) =>
    Match.value(message.author).pipe(
      Match.discriminatorsExhaustive("type")({
        person: (person) => person.name ?? "You",
        pi: () => agentLabel,
        bot: (bot) => bot.name,
      }),
    );

  const switches = interlocutorSwitches(thread.entries, agentLabel, bots);

  const responseIssue = Match.value(thread.status).pipe(
    Match.when("failed", () => "Response failed"),
    Match.when("interrupted", () => "Response interrupted"),
    Match.orElse(() => undefined),
  );

  return (
    <MessageScroller
      className="h-full"
      navigation="rail"
      contentClassName="mx-auto w-full max-w-3xl space-y-7 pt-1 pb-10"
      smooth={false}
      onFollowChange={onFollowChange}
      viewportRef={viewportRef}
      viewportProps={{
        role: "region",
        "aria-label": "Thread transcript",
        tabIndex: 0,
      }}
      contentProps={{
        role: "log",
        "aria-label": "Messages",
        "aria-live": "polite",
        "aria-relevant": "additions text",
        "aria-busy": thread.loading || thread.status === "preparing" || thread.status === "running",
      }}
    >
      {pullRequests}
      {thread.entries.map((entry, index) => {
        const switched = switches.get(entry.id);
        const rendered = Match.value(entry).pipe(
          Match.discriminatorsExhaustive("kind")({
            activity: (activity) =>
              activity.steps.length > 0 ? (
                <PrimaryRunActivity key={activity.id} activity={activity} bots={bots} />
              ) : null,
            delegation: (delegation) =>
              isConsult(delegation) ? (
                <AgentConversation
                  key={delegation.id}
                  delegation={delegation}
                  agentLabel={agentLabel}
                  bots={bots}
                />
              ) : (
                <DelegatedRun key={delegation.id} delegation={delegation} />
              ),
            notice: (notice) => <TranscriptNotice key={notice.id} notice={notice} />,
            message: (message) => {
              const live = active && !message.complete;

              return message.role === "assistant" && !message.text && live ? null : (
                <TranscriptMessage
                  key={message.id}
                  message={message}
                  missionId={mission.id}
                  label={authorLabel(message)}
                  showAuthor={
                    message.role === "assistant" ||
                    (message.author.type === "person" && message.author.name !== null)
                  }
                  continued={continuesBurst(thread.entries[index - 1], message)}
                  avatar={authorAvatar(message.author, bots)}
                  bots={bots}
                  live={live}
                  streaming={live && !message.responseError && !thread.loading && !thread.error}
                  repositories={project?.repositories ?? noRepositories}
                  rewindBlocked={rewindBlocker(
                    account,
                    {
                      entries: thread.entries,
                      active,
                      connected: !connectionLost,
                    },
                    message,
                  )}
                  onReply={onReply}
                  onRewind={onRewind}
                />
              );
            },
          }),
        );

        return switched && rendered ? (
          <Fragment key={entry.id}>
            <InterlocutorDivider agent={switched} />
            {rendered}
          </Fragment>
        ) : (
          rendered
        );
      })}
      {thread.loading && (
        <div className="flex items-center justify-center">
          <ThinkingShimmer>Restoring thread…</ThinkingShimmer>
        </div>
      )}
      {!thread.loading && !thread.error && !active && thread.entries.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>
              <h2>No messages yet</h2>
            </EmptyTitle>
            <EmptyDescription>Send a message to continue this thread.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {thread.statusMessage &&
        thread.status !== "awaiting-approval" &&
        !responseIssue &&
        !thread.error &&
        (thread.status === "preparing" ? (
          <p className="flex min-h-7 items-center gap-1.5 text-sm break-words text-muted-foreground transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity">
            <CookingPan />
            <ThinkingShimmer>{thread.statusMessage}</ThinkingShimmer>
          </p>
        ) : (
          <p className="text-sm break-words">{thread.statusMessage}</p>
        ))}
      {!connectionLost && !thread.loading && (responseIssue || thread.error) && (
        <Alert variant="destructive">
          <IconExclamationTriangle aria-hidden="true" />
          <AlertTitle>
            <h2>{thread.error ? "Thread history unavailable" : responseIssue}</h2>
          </AlertTitle>
          <AlertDescription>
            <p>
              {thread.error
                ? "Retry loading the transcript before sending another message."
                : thread.status === "interrupted"
                  ? "The response was interrupted. Send a message to continue."
                  : "Review the error details, then send a message when ready."}
            </p>
            {(thread.statusMessage || thread.error) && (
              <details>
                <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
                  Error details
                </summary>
                <ScrollArea
                  className="mt-2 flex max-h-40 flex-col break-words"
                  viewportProps={{
                    role: "region",
                    "aria-label": "Technical error details",
                  }}
                >
                  {thread.statusMessage && (
                    <pre className="font-mono whitespace-pre-wrap break-words">
                      {thread.statusMessage}
                    </pre>
                  )}
                  {thread.error && thread.error !== thread.statusMessage && (
                    <pre className="font-mono whitespace-pre-wrap break-words">{thread.error}</pre>
                  )}
                </ScrollArea>
              </details>
            )}
            {thread.error && (
              <Button type="button" variant="outline" size="sm" onClick={thread.retry}>
                Retry thread
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {thread.approvals.map((approval) => (
        <ApprovalRequest
          key={approval.approvalId}
          missionId={mission.id}
          threadId={threadId}
          approval={approval}
        />
      ))}
    </MessageScroller>
  );
});

export function MissionThread({
  mission,
  threadId,
  project,
  thread,
  pullRequests,
  stop,
  stopping,
  stopReason,
  stopError,
}: {
  mission: Mission;
  threadId: string;
  project: Project | null;
  thread: ThreadState;
  pullRequests?: ReactNode;
  stop: () => void;
  stopping: boolean;
  stopReason?: string;
  stopError?: string;
}) {
  const { view, connectionLost } = useDesktopState();
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === mission.agentAccountId)
      : undefined;

  const [prompt, setPrompt] = useState(emptyComposerValue);
  const agents = useMemo(
    () =>
      view.status === "ready"
        ? view.snapshot.bots.filter((bot) => botAvailableIn(bot, project?.id ?? null))
        : [],
    [view, project?.id],
  );

  const lastPrompt = thread.entries.findLast(
    (entry): entry is ThreadMessage => entry.kind === "message" && entry.role === "user",
  );

  const lastPromptContext = lastPrompt?.context ?? null;
  const lastPromptKey = `${threadId}:${lastPrompt?.messageId ?? ""}`;
  const [recipients, setRecipients] = useState<Recipient[]>(() =>
    messageRecipients(lastPromptContext),
  );

  const [recipientsFollow, setRecipientsFollow] = useState(lastPromptKey);

  if (recipientsFollow !== lastPromptKey) {
    setRecipientsFollow(lastPromptKey);
    setRecipients(messageRecipients(lastPromptContext));
  }

  const mentionedAgents = mentionedRecipients(promptContext(prompt, []).mentions);
  const mentionedKey = mentionedAgents.map(recipientKey).join(",");
  const [followedMentions, setFollowedMentions] = useState(mentionedKey);

  if (followedMentions !== mentionedKey) {
    setFollowedMentions(mentionedKey);

    if (mentionedAgents.length) setRecipients(mentionedAgents);
  }

  const shownRecipients = availableRecipients(recipients, agents);

  const recipientNamesShown = nameList(recipientNames(shownRecipients, agents));
  const forBots = shownRecipients.some((recipient) => recipient.type === "bot");
  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const mounted = useRef(true);
  const submitting = useRef(false);
  const input = useRef<PromptComposerHandle>(null);
  const restoreFocus = useRef(false);
  const focusComposer = useRef(false);
  const shownMissionId = useRef(mission.id);
  const viewport = useRef<HTMLElement>(null);
  const [following, setFollowing] = useState(true);
  const [selection, setSelection] = useState<{
    model: string | null;
    traits: ModelTraits;
  }>({
    model: mission.model,
    traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
  });

  const approvalMode =
    view.status === "ready"
      ? threadApprovalMode(view.snapshot.threadSettings)
      : mission.approvalMode;

  const catalog = useAccountModels(mission.agentAccountId);
  const selectedModel =
    selection.model === null
      ? catalog.default.model
      : catalog.all.find((item) => item.id === selection.model);

  const active = isActive(thread.status);
  const canSteer = engineSupports(account, "turns.steer");
  const busyDelivery =
    view.status === "ready" ? view.snapshot.threadSettings.busyDelivery : "queue";

  const queue =
    view.status === "ready"
      ? view.snapshot.promptQueues.find((item) => item.threadId === threadId)
      : undefined;

  const runningDelegations = thread.entries.filter(
    (entry): entry is Delegation =>
      entry.kind === "delegation" && entry.consult === null && isActive(entry.status),
  );

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!sending && restoreFocus.current) {
      restoreFocus.current = false;
      input.current?.focus();
    }
  }, [sending]);

  useEffect(() => {
    if (!focusComposer.current) return;
    focusComposer.current = false;
    // SAFETY: the editor commits the new value in a batched update that skips DOM selection, so focusing in the same tick is dropped.
    const frame = requestAnimationFrame(() => input.current?.focusEnd());

    return () => cancelAnimationFrame(frame);
  }, [prompt]);

  const harness = mission.harnessId ? harnessName(mission.harnessId) : "Agent";
  const reply = useCallback(
    (message: ThreadMessage) => {
      const mention = messageMention(
        {
          type: "message",
          messageId: message.messageId,
          role: message.role,
          excerpt: ellipsize(message.text.trim(), replyExcerptLimit),
        },
        message.role === "user" ? "you" : harness,
      );

      const continued = replyRecipients(message.author);

      if (continued) setRecipients(continued);
      focusComposer.current = true;
      setPrompt((current) => {
        if (current.mentions.some((item) => item.mention.key === mention.key)) return current;

        const lead = current.text && !/\s$/.test(current.text) ? `${current.text} ` : current.text;

        return {
          text: `${lead}${mention.text} `,
          mentions: [
            ...current.mentions,
            {
              start: lead.length,
              end: lead.length + mention.text.length,
              mention,
            },
          ],
        };
      });
    },
    [harness],
  );

  const missionId = mission.id;
  const repositories = project?.repositories ?? noRepositories;

  useEffect(() => {
    shownMissionId.current = missionId;
  }, [missionId]);

  const rewind = useCallback(
    async (message: ThreadMessage) => {
      const rewound = await Effect.runPromise(
        Effect.tryPromise({
          try: () => desktop.rewindThread(missionId, threadId, message.messageId),
          catch: (failure) => failure,
        }).pipe(
          Effect.as(true),
          Effect.catch((failure) =>
            Effect.sync(() => {
              toast.error(userMessage(failure));

              return false;
            }),
          ),
        ),
      );

      if (!rewound) return false;

      if (mounted.current && shownMissionId.current === missionId && message.role === "user") {
        focusComposer.current = true;
        setError(undefined);
        setPrompt(restoredPrompt(message, repositories));
      }

      return true;
    },
    [missionId, threadId, repositories],
  );

  useEffect(() => {
    setSelection({
      model: mission.model,
      traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
    });
  }, [mission.model, mission.effort, mission.effortAuto]);

  useEffect(() => {
    setPrompt(projectIndependentValue);
    setAttachments([]);
    setNotice(undefined);
  }, [mission.id]);

  async function send() {
    if (submitting.current || thread.loading || thread.error) return;

    if (!prompt.text.trim()) {
      setError("Write a message before sending.");
      input.current?.focus();

      return;
    }

    if (prompt.text.length > 16384) {
      setError("Shorten your message to 16,384 characters or fewer.");
      input.current?.focus();

      return;
    }

    submitting.current = true;
    setSending(true);
    setError(undefined);
    setNotice(undefined);
    const steering = active && busyDelivery === "steer";

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.sendMessage({
            type: "send-message",
            missionId: mission.id,
            threadId,
            prompt: prompt.text,
            context: {
              ...promptContext(prompt, attachments),
              recipients: shownRecipients,
            },
            model: selection.model,
            effort: selection.traits.effort,
            effortAuto: selection.traits.auto && catalog.hasClassifier,
            approvalMode,
            delivery: promptDelivery(active, busyDelivery, canSteer && !forBots),
          }),
        catch: (failure) => failure,
      }).pipe(
        Effect.map((delivery) => {
          if (mounted.current) {
            setPrompt(emptyComposerValue);
            setAttachments([]);

            if (steering && delivery === "queued")
              setNotice(
                canSteer
                  ? "The agent couldn't take your message yet, so it's queued."
                  : `${steerUnsupported} Your message is queued instead.`,
              );
          }
        }),
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (mounted.current) setError(userMessage(failure));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            submitting.current = false;

            if (mounted.current) {
              restoreFocus.current = true;
              setSending(false);
            }
          }),
        ),
      ),
    );
  }

  return (
    <section
      className="flex min-h-0 min-w-0 w-full flex-1 flex-col px-4"
      aria-label="Mission thread"
    >
      <div className="relative min-h-0 flex-1">
        <ThreadTranscript
          mission={mission}
          threadId={threadId}
          project={project}
          thread={thread}
          active={active}
          connectionLost={connectionLost}
          pullRequests={pullRequests}
          account={account}
          bots={view.status === "ready" ? view.snapshot.bots : agents}
          onReply={reply}
          onRewind={rewind}
          onFollowChange={setFollowing}
          viewportRef={viewport}
        />
        {!following && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                const node = viewport.current;
                node?.scrollTo({ top: node.scrollHeight, behavior: "instant" });
              }}
            >
              Jump to latest
            </Button>
          </div>
        )}
      </div>
      <div className="w-full shrink-0 px-10 pt-0.5 pb-3">
        <div className="mx-auto w-full max-w-3xl">
          {stopError && !connectionLost && (
            <Alert variant="destructive" className="mb-2">
              <AlertTitle>Unable to stop the agent</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
          {runningDelegations.length > 0 && <RunningSubagents delegations={runningDelegations} />}
          {notice && (
            <p role="status" className="mb-2 px-1 text-xs text-muted-foreground">
              {notice}
            </p>
          )}
          <div className="relative">
            <QueuedPrompts
              missionId={mission.id}
              threadId={threadId}
              queue={queue}
              repositories={project?.repositories ?? noRepositories}
              active={active}
              canSteer={canSteer}
              disabled={connectionLost}
            />
            <TeaserFruit active={active} threadId={threadId} />
          </div>
          <div className="relative">
            <PromptComposer
              ref={input}
              value={prompt}
              onValueChange={setPrompt}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              projectId={project?.id ?? null}
              missionId={mission.id}
              agentAccountId={mission.agentAccountId}
              repositories={project?.repositories ?? noRepositories}
              onSubmit={() => void send()}
              formLabel="Send message"
              label="Message"
              placeholder={`Message ${recipientNamesShown}… @ to address another agent`}
              disabled={sending || !!thread.error}
              blocked={thread.loading}
              error={error}
              controls={
                <>
                  <RecipientPicker
                    recipients={shownRecipients}
                    bots={agents}
                    disabled={sending}
                    onRecipientsChange={setRecipients}
                  />
                  <ComposerControlSeparator />
                  <ModelSelector
                    value={
                      mission.agentAccountId
                        ? {
                            agentAccountId: mission.agentAccountId,
                            model: selection.model,
                          }
                        : null
                    }
                    onValueChange={(choice, entry) =>
                      setSelection((current) => ({
                        model: choice.model,
                        traits: supportedTraits(entry, current.traits, catalog.hasClassifier),
                      }))
                    }
                    lockedAccountId={mission.agentAccountId}
                    placeholder="Account unavailable"
                    disabled={sending || !mission.agentAccountId}
                  />
                  {hasTraits(selectedModel) && (
                    <>
                      <ComposerControlSeparator />
                      <TraitsControl
                        model={selectedModel}
                        value={selection.traits}
                        defaultEffort={selection.model === null ? catalog.default.effort : null}
                        defaultAuto={selection.model === null && catalog.default.effortAuto}
                        autoAvailable={catalog.hasClassifier}
                        onValueChange={(traits) =>
                          setSelection((current) => ({ ...current, traits }))
                        }
                        disabled={sending}
                      />
                    </>
                  )}
                </>
              }
              submit={
                active || stopping ? (
                  <>
                    {prompt.text.trim() && (
                      <PromptSubmit
                        label={
                          busyDelivery === "steer" && canSteer ? "Steer message" : "Queue message"
                        }
                        busy={sending}
                        disabled={sending || !!thread.error}
                      />
                    )}
                    <PromptSubmit
                      mode="stop"
                      label="Stop agent"
                      busy={stopping}
                      disabled={Boolean(stopReason)}
                      aria-describedby={stopReason ? `stop-reason-${threadId}` : undefined}
                      onStop={() => void stop()}
                    />
                    {stopReason && (
                      <span id={`stop-reason-${threadId}`} className="sr-only">
                        {stopReason}
                      </span>
                    )}
                  </>
                ) : (
                  <PromptSubmit
                    label="Send message"
                    busy={sending || thread.loading}
                    disabled={sending || thread.loading || !!thread.error}
                  />
                )
              }
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function continuesBurst(
  previous: ThreadProjection["entries"][number] | undefined,
  message: ThreadMessage,
): boolean {
  if (message.role !== "assistant" || previous?.kind !== "message") return false;
  if (previous.role !== "assistant" || !previous.text || previous.turn !== message.turn)
    return false;

  return sameAuthor(previous.author, message.author);
}

function interlocutorOf(
  entry: ThreadProjection["entries"][number],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): AgentIdentity | null {
  const pi = { name: piLabel, avatar: piAvatar };

  if (entry.kind === "activity") {
    if (entry.steps.length === 0) return null;
    if (!entry.agent) return pi;

    return entry.agent.botId === null
      ? { name: entry.agent.name, avatar: piAvatar }
      : { name: entry.agent.name, avatar: botAvatarById(bots, entry.agent.botId) };
  }

  if (entry.kind !== "message" || entry.role !== "assistant" || !entry.text) return null;

  return entry.author.type === "bot"
    ? { name: entry.author.name, avatar: botAvatarById(bots, entry.author.botId) }
    : pi;
}

function interlocutorSwitches(
  entries: ThreadProjection["entries"],
  piLabel: string,
  bots: ReadonlyArray<Pick<Bot, "id" | "avatar">>,
): Map<string, AgentIdentity> {
  const switches = new Map<string, AgentIdentity>();
  let current: string | null = null;

  for (const entry of entries) {
    const interlocutor = interlocutorOf(entry, piLabel, bots);

    if (interlocutor === null) continue;
    if (current !== null && interlocutor.name !== current) switches.set(entry.id, interlocutor);
    current = interlocutor.name;
  }

  return switches;
}

function InterlocutorDivider({ agent }: { agent: AgentIdentity }) {
  const { name } = agent;

  return (
    <div
      role="separator"
      aria-label={`Now talking with ${name}`}
      className="flex items-center gap-3"
    >
      <Separator className="flex-1" aria-hidden="true" />
      <span className="shrink-0 text-xs text-muted-foreground">
        Now talking with{" "}
        <span className="font-medium text-foreground">
          <AgentName agent={agent} />
        </span>
      </span>
      <Separator className="flex-1" aria-hidden="true" />
    </div>
  );
}
