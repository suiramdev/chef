import { type Bot, isThreadUnread, replyExcerptLimit } from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import { Link, useLocation } from "@tanstack/react-router";
import { Effect } from "effect";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { usePlanLimit } from "../../../features/select-model";
import { usePromptSuggestion } from "../../../features/suggest-prompt";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { ellipsize } from "../../../shared/lib/ellipsize";
import type { AgentMood } from "../../../shared/ui/agent-avatar";
import {
  emptyComposerValue,
  messageMention,
  PromptComposer,
  promptContext,
  PromptSubmit,
  sentValue,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { ChatTranscript, HeldMessages, type ThreadMessage } from "../../../widgets/chat-transcript";
import { ConversationToasts } from "../../../widgets/conversation-toasts";
import { agentMood } from "../model/agent-mood";
import { useAgentChat } from "../model/use-agent-chat";
import { WaitingOnYou } from "./WaitingOnYou";

const statusLabels = {
  idle: "",
  preparing: "Preparing…",
  running: "Agent responding…",
  "awaiting-approval": "Waiting for your approval",
  completed: "Response complete",
  failed: "Agent failed",
  cancelled: "Agent stopped",
  interrupted: "Agent interrupted",
};

const noRepositories: never[] = [];

const promptLimit = 16384;

const seededVisits = new Set<string>();

function appended(current: ComposerEditorValue, added: ComposerEditorValue): ComposerEditorValue {
  if (!current.text.trim()) return added;
  const lead = `${current.text.trimEnd()}\n\n`;

  return {
    text: lead + added.text,
    mentions: [
      ...current.mentions,
      ...added.mentions.map((item) => ({
        ...item,
        start: item.start + lead.length,
        end: item.end + lead.length,
      })),
    ],
  };
}

function EarlierMessages({
  more,
  loading,
  reading,
  onLoad,
  root,
}: {
  more: boolean;
  loading: boolean;
  reading: boolean;
  onLoad(): void;
  root: HTMLElement | null;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const load = useRef(onLoad);

  useLayoutEffect(() => {
    load.current = onLoad;
  });

  useEffect(() => {
    const node = sentinel.current;

    if (!more || !reading || !node || !root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) load.current();
      },
      { root, rootMargin: "200px 0px 0px 0px" },
    );

    observer.observe(node);

    return () => observer.disconnect();
  }, [more, reading, root]);

  if (!more) return null;

  return (
    <div ref={sentinel} className="flex justify-center">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-busy={loading}
        disabled={loading}
        onClick={onLoad}
      >
        {loading && <Spinner aria-hidden="true" role={undefined} />}
        {loading ? "Loading earlier messages…" : "Load earlier messages"}
      </Button>
    </div>
  );
}

export function AgentChat({
  agent,
  onMoodChange,
}: {
  agent: Bot;
  onMoodChange(mood: AgentMood | undefined): void;
}) {
  const { view, connectionLost } = useDesktopState();
  const archived = agent.archivedAt !== null;
  const visit = useLocation({ select: (location) => location.state.__TSR_key });
  const shown = useLocation({ select: (location) => location.pathname === `/agents/${agent.id}` });
  const seededPrompt = useLocation({ select: (location) => location.state.agentPrompt });
  const seededMentions = useLocation({ select: (location) => location.state.agentMentions });
  const bots = view.status === "ready" ? view.snapshot.bots : [];
  const record =
    view.status === "ready"
      ? view.snapshot.threads.find(
          (thread) => thread.botId === agent.id && thread.missionId === null,
        )
      : undefined;

  const chat = useAgentChat(agent.id, record?.id ?? null);
  const mood = chat.loading ? undefined : agentMood(chat);

  useEffect(() => {
    onMoodChange(mood);
  }, [mood, onMoodChange]);

  const threadId = chat.threadId ?? record?.id ?? null;
  const active = ["preparing", "running", "awaiting-approval"].includes(chat.status);
  const held = useMemo(
    () =>
      view.status === "ready" && threadId
        ? view.snapshot.heldMessages.filter((item) => item.threadId === threadId)
        : [],
    [view, threadId],
  );

  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find(
          (item) =>
            item.id === agent.agentAccountId ||
            (agent.agentAccountId === null && item.harnessId === agent.harnessId),
        )
      : undefined;

  const limit = usePlanLimit(account?.id ?? null, agent.model, chat.status);
  const rootAgent = useMemo(() => ({ botId: agent.id, name: agent.name }), [agent.id, agent.name]);
  const [prompt, setPrompt] = useState(emptyComposerValue);
  const lastEntry = chat.entries.findLast((entry) => entry.kind === "message");
  const suggestion = usePromptSuggestion(
    threadId,
    chat.status === "completed" &&
      !chat.loading &&
      !chat.error &&
      !archived &&
      held.length === 0 &&
      lastEntry?.role === "assistant"
      ? lastEntry.messageId
      : null,
    !prompt.text,
  );

  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string>();
  const [following, setFollowing] = useState(true);
  const [viewportNode, setViewportNode] = useState<HTMLElement | null>(null);
  const viewport = useRef<HTMLElement | null>(null);
  const input = useRef<PromptComposerHandle>(null);
  const mounted = useRef(true);
  const submitting = useRef(false);
  const restoreFocus = useRef(false);
  const focusComposer = useRef(false);
  const seeded = useRef<ComposerEditorValue | undefined>(undefined);
  const fromBottom = useRef<number | null>(null);
  const marked = useRef<string | undefined>(undefined);
  const readKey =
    record && isThreadUnread(record) ? `${record.id}@${record.lastActivityAt}` : undefined;

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    if (viewport.current !== viewportNode) setViewportNode(viewport.current);
  });

  useEffect(() => {
    if (!readKey || !record || marked.current === readKey) return;
    marked.current = readKey;
    void desktop
      .navigate({ type: "set-thread-read", missionId: null, threadId: record.id, read: true })
      .catch(() => toast.error("Couldn't mark this chat as read."));
  }, [readKey, record]);

  useEffect(() => {
    if (!sending && restoreFocus.current) {
      restoreFocus.current = false;
      input.current?.focus();
    }
  }, [sending]);

  useEffect(() => {
    if (!focusComposer.current) return;
    focusComposer.current = false;
    const frame = requestAnimationFrame(() => input.current?.focusEnd());

    return () => cancelAnimationFrame(frame);
  }, [prompt]);

  useEffect(() => {
    if (!shown || !visit || seededPrompt === undefined || seededVisits.has(visit)) return;
    seededVisits.add(visit);

    const value = appended(prompt, sentValue(seededPrompt, seededMentions ?? [], noRepositories));

    seeded.current = value;
    setPrompt(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visit, shown]);

  useEffect(() => {
    if (prompt !== seeded.current) return;
    const frame = requestAnimationFrame(() => input.current?.focusEnd());

    return () => cancelAnimationFrame(frame);
  }, [prompt]);

  useLayoutEffect(() => {
    const node = viewport.current;
    const distance = fromBottom.current;

    if (!node || distance === null) return;
    fromBottom.current = null;
    node.scrollTop = node.scrollHeight - distance;
  }, [chat.first]);

  const loadOlder = useCallback(() => {
    const node = viewport.current;

    if (!chat.more || chat.loadingOlder) return;
    if (node) fromBottom.current = node.scrollHeight - node.scrollTop;
    chat.loadOlder();
  }, [chat]);

  const reply = useCallback(
    (message: ThreadMessage) => {
      const mention = messageMention(
        {
          type: "message",
          messageId: message.messageId,
          role: message.role,
          excerpt: ellipsize(message.text.trim(), replyExcerptLimit),
        },
        message.role === "user" ? "you" : agent.name,
      );

      focusComposer.current = true;
      setPrompt((current) => {
        if (current.mentions.some((item) => item.mention.key === mention.key)) return current;
        const lead = current.text && !/\s$/.test(current.text) ? `${current.text} ` : current.text;

        return {
          text: `${lead}${mention.text} `,
          mentions: [
            ...current.mentions,
            { start: lead.length, end: lead.length + mention.text.length, mention },
          ],
        };
      });
    },
    [agent.name],
  );

  const deliver = useCallback(
    (text: string, context: ReturnType<typeof promptContext>) =>
      desktop.sendAgentMessage({
        type: "send-agent-message",
        botId: agent.id,
        prompt: text,
        context,
      }),
    [agent.id],
  );

  const sendFromInterface = useCallback(
    (text: string) => {
      if (text.length > promptLimit) {
        toast.error("This action's message is longer than 16,384 characters, so it wasn't sent.");

        return;
      }

      void Effect.runPromise(
        Effect.tryPromise({
          try: () => deliver(text, promptContext(emptyComposerValue, [])),
          catch: (failure) => failure,
        }).pipe(
          Effect.asVoid,
          Effect.catch((failure) => Effect.sync(() => toast.error(userMessage(failure)))),
        ),
      );
    },
    [deliver],
  );

  async function send() {
    if (submitting.current || chat.loading) return;

    if (!prompt.text.trim()) {
      setError("Write a message before sending.");
      input.current?.focus();

      return;
    }

    if (prompt.text.length > promptLimit) {
      setError("Shorten your message to 16,384 characters or fewer.");
      input.current?.focus();

      return;
    }

    submitting.current = true;
    setSending(true);
    setError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () => deliver(prompt.text, promptContext(prompt, attachments)),
        catch: (failure) => failure,
      }).pipe(
        Effect.map(() => {
          if (!mounted.current) return;
          suggestion.dismiss();
          setPrompt(emptyComposerValue);
          setAttachments([]);
          const node = viewport.current;

          node?.scrollTo({ top: node.scrollHeight, behavior: "instant" });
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

  async function stop() {
    if (!active || connectionLost || stopping || !threadId) return;
    setStopping(true);
    setStopError(undefined);

    await Effect.runPromise(
      Effect.tryPromise({
        try: () => desktop.cancelRun(null, threadId),
        catch: (failure) => failure,
      }).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            if (mounted.current) setStopError(userMessage(failure));
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (mounted.current) setStopping(false);
          }),
        ),
      ),
    );
  }

  return (
    <section
      aria-label={`Chat with ${agent.name}`}
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col px-4"
    >
      <span role="status" className="sr-only">
        {chat.loading
          ? "Restoring chat…"
          : chat.approvals.length > 0
            ? statusLabels["awaiting-approval"]
            : statusLabels[chat.status]}
      </span>
      <div className="relative min-h-0 flex-1">
        {threadId ? (
          <ChatTranscript
            missionId={null}
            threadId={threadId}
            repositories={noRepositories}
            thread={chat}
            active={active}
            connectionLost={connectionLost}
            account={account}
            bots={bots}
            rootAgent={rootAgent}
            onReply={reply}
            onPrompt={sendFromInterface}
            onFollowChange={setFollowing}
            viewportRef={viewport}
            start={
              <EarlierMessages
                more={chat.more}
                loading={chat.loadingOlder}
                reading={!following}
                onLoad={loadOlder}
                root={viewportNode}
              />
            }
            empty={<AgentIntro agent={agent} />}
          />
        ) : chat.loading ? null : chat.error ? (
          <Alert variant="destructive" className="mx-auto mt-6 max-w-3xl">
            <AlertTitle>
              <h2>Chat unavailable</h2>
            </AlertTitle>
            <AlertDescription>
              <p>{chat.error}</p>
              <Button type="button" variant="outline" size="sm" onClick={chat.retry}>
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <AgentIntro agent={agent} />
        )}
        {!following && threadId && (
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
              <AlertTitle>Unable to stop {agent.name}</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
          <WaitingOnYou agent={agent} />
          {threadId && !archived && (
            <ConversationToasts
              threadId={threadId}
              limit={limit}
              limitAction={
                <Button
                  variant="ghost"
                  size="sm"
                  render={<Link to="/settings/agents/$agentId" params={{ agentId: agent.id }} />}
                >
                  Choose another model
                </Button>
              }
            />
          )}
          {threadId && (
            <HeldMessages threadId={threadId} messages={held} repositories={noRepositories} />
          )}
          <PromptComposer
            ref={input}
            value={prompt}
            onValueChange={setPrompt}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            projectId={null}
            missionId={null}
            chatBotId={agent.id}
            agentAccountId={agent.agentAccountId ?? account?.id ?? null}
            repositories={noRepositories}
            onSubmit={() => void send()}
            formLabel={`Message ${agent.name}`}
            label="Message"
            placeholder={
              archived
                ? `${agent.name} is archived, so this chat is read-only.`
                : active
                  ? `${agent.name} is working. Your messages reach it as it works.`
                  : `Message ${agent.name}…`
            }
            suggestion={suggestion.prompt}
            autoFocus
            disabled={sending || archived}
            blocked={chat.loading}
            error={error}
            contextUsage={chat.contextUsage}
            submit={
              active || stopping ? (
                <>
                  {prompt.text.trim() && (
                    <PromptSubmit label="Send message" busy={sending} disabled={sending} />
                  )}
                  <PromptSubmit
                    mode="stop"
                    label="Stop agent"
                    busy={stopping}
                    disabled={connectionLost || stopping}
                    onStop={() => void stop()}
                  />
                </>
              ) : (
                <PromptSubmit
                  label="Send message"
                  busy={sending || chat.loading}
                  disabled={sending || chat.loading || archived}
                />
              )
            }
          />
        </div>
      </div>
    </section>
  );
}

function AgentIntro({ agent }: { agent: Bot }) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>
          <h2>Start a chat with {agent.name}</h2>
        </EmptyTitle>
        <EmptyDescription>
          {agent.description || `${agent.name}, ${agent.title}. Ask anything to get started.`}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
