import { type ModelTraits } from "@chef/client-runtime/agent-models";
import { ellipsize } from "@chef/client-runtime/ellipsize";
import { messageMention, sentMention } from "@chef/client-runtime/mentions";
import { type Delegation, type ThreadMessage } from "@chef/client-runtime/thread-projection";
import { workDoneStep, workDoneSuggestion } from "@chef/client-runtime/work-done";
import {
  type Bot,
  replyExcerptLimit,
  threadApprovalMode,
  type Project,
  type Mission,
} from "@chef/domain";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import type { ComposerEditorValue } from "@chef/ui/components/composer-editor";
import { useNavigate } from "@tanstack/react-router";
import { Effect } from "effect";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { TeaserFruit } from "../../../features/fruit-easter-egg";
import { ModelSelector, useAccountModels } from "../../../features/select-model";
import { usePromptSuggestion } from "../../../features/suggest-prompt";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import {
  emptyComposerValue,
  projectIndependentValue,
  PromptComposer,
  promptContext,
  PromptSubmit,
  withoutMention,
  type ComposerAttachment,
  type PromptComposerHandle,
} from "../../../shared/ui/prompt-composer";
import { ServerOffline } from "../../../shared/ui/server-offline";
import { ChatTranscript, HeldMessages, type ThreadState } from "../../../widgets/chat-transcript";
import { ConversationToasts } from "../../../widgets/conversation-toasts";
import { useDismissedWorkDone } from "../model/use-dismissed-work-done";
import { useMissionPrompt } from "../model/use-mission-prompt";
import { useWorkDonePullRequests } from "../model/use-work-done-pull-requests";
import { ArchivedNotice } from "./ArchivedNotice";
import { WorkDoneToast } from "./WorkDoneToast";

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

const noRepositories: Project["repositories"] = [];

const noBots: ReadonlyArray<Bot> = [];

export function MissionThread({
  mission,
  threadId,
  project,
  thread,
  stop,
  stopping,
  stopReason,
  stopError,
}: {
  mission: Mission;
  threadId: string;
  project: Project | null;
  thread: ThreadState;
  stop: () => void;
  stopping: boolean;
  stopReason?: string;
  stopError?: string;
}) {
  const { view, connectionLost } = useDesktopState();
  const navigate = useNavigate();
  const account =
    view.status === "ready"
      ? view.snapshot.agentAccounts.find((item) => item.id === mission.agentAccountId)
      : undefined;

  const [prompt, setPrompt] = useState(emptyComposerValue);
  const bots = view.status === "ready" ? view.snapshot.bots : noBots;
  const answerer = bots.find((bot) => bot.id === mission.ownerBotId);
  const rootAgent = useMemo(
    () => (answerer ? { botId: answerer.id, name: answerer.name } : null),
    [answerer],
  );

  const [attachments, setAttachments] = useState<ReadonlyArray<ComposerAttachment>>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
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

  const active = isActive(thread.status);
  const archived = mission.archivedAt !== null;
  const held = useMemo(
    () =>
      view.status === "ready"
        ? view.snapshot.heldMessages.filter((item) => item.threadId === threadId)
        : [],
    [view, threadId],
  );

  const lastEntry = thread.entries.findLast((entry) => entry.kind === "message");
  const missionPrompt = useMissionPrompt(mission, threadId, thread);
  const workDone = useWorkDonePullRequests(mission, thread.workDoneMessageId);
  const { dismissed, dismiss } = useDismissedWorkDone(mission.id, thread.workDoneMessageId);
  const suggestion = usePromptSuggestion(
    threadId,
    thread.status === "completed" &&
      !thread.loading &&
      !thread.error &&
      !archived &&
      held.length === 0 &&
      lastEntry?.role === "assistant"
      ? lastEntry.messageId
      : null,
    !prompt.text,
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

  const reply = useCallback((message: ThreadMessage) => {
    const mention = messageMention(
      {
        type: "message",
        messageId: message.messageId,
        role: message.role,
        excerpt: ellipsize(message.text.trim(), replyExcerptLimit),
      },
      message.role === "user" ? "you" : "the agent",
    );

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
  }, []);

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

  const fork = useCallback(
    (message: ThreadMessage) =>
      Effect.runPromise(
        Effect.tryPromise({
          try: () => desktop.forkMission(missionId, threadId, message.messageId),
          catch: (failure) => failure,
        }).pipe(
          Effect.flatMap((forked) =>
            Effect.tryPromise({
              try: () =>
                navigate({ to: "/missions/$missionId", params: { missionId: forked.missionId } }),
              catch: (failure) => failure,
            }),
          ),
          Effect.catch((failure) =>
            Effect.sync(() => {
              toast.error(userMessage(failure));
            }),
          ),
        ),
      ),
    [missionId, threadId, navigate],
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
  }, [mission.id]);

  // SAFETY: a button or form in a generated interface sends its message with the composer's current model choice, leaving the composer's draft untouched.
  const sendInterfacePrompt = useRef<(text: string) => void>(() => {});

  useLayoutEffect(() => {
    sendInterfacePrompt.current = (text) => {
      if (thread.loading || thread.error) return;

      if (archived) {
        toast.error("This mission is archived, so it's read-only. Unarchive it to continue.");

        return;
      }

      if (text.length > 16384) {
        toast.error("This action's message is longer than 16,384 characters, so it wasn't sent.");

        return;
      }

      void Effect.runPromise(
        Effect.tryPromise({
          try: () =>
            desktop.sendMessage({
              type: "send-message",
              missionId: mission.id,
              threadId,
              prompt: text,
              context: promptContext(emptyComposerValue, []),
              model: selection.model,
              effort: selection.traits.effort,
              effortAuto: selection.traits.auto && catalog.hasClassifier,
              approvalMode,
            }),
          catch: (failure) => failure,
        }).pipe(
          Effect.asVoid,
          Effect.catch((failure) => Effect.sync(() => toast.error(userMessage(failure)))),
        ),
      );
    };
  });

  const sendFromInterface = useCallback((text: string) => sendInterfacePrompt.current(text), []);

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

    await Effect.runPromise(
      Effect.tryPromise({
        try: () =>
          desktop.sendMessage({
            type: "send-message",
            missionId: mission.id,
            threadId,
            prompt: prompt.text,
            context: promptContext(prompt, attachments),
            model: selection.model,
            effort: selection.traits.effort,
            effortAuto: selection.traits.auto && catalog.hasClassifier,
            approvalMode,
          }),
        catch: (failure) => failure,
      }).pipe(
        Effect.map(() => {
          if (mounted.current) {
            suggestion.dismiss();
            setPrompt(emptyComposerValue);
            setAttachments([]);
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
      aria-label="Mission conversation"
    >
      <div className="relative min-h-0 flex-1">
        <ChatTranscript
          missionId={mission.id}
          threadId={threadId}
          repositories={repositories}
          thread={thread}
          active={active}
          connectionLost={connectionLost}
          account={account}
          bots={bots}
          rootAgent={rootAgent}
          onReply={archived ? undefined : reply}
          onRewind={archived ? undefined : rewind}
          onFork={fork}
          onPrompt={sendFromInterface}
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
          <ServerOffline description="The mission keeps running there. Its latest state appears once Chef reconnects." />
          {stopError && !connectionLost && (
            <Alert variant="destructive" className="mb-2">
              <AlertTitle>Unable to stop the agent</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
          {!archived && (
            <ConversationToasts threadId={threadId} onDismissed={() => input.current?.focus()}>
              {workDone.flatMap((entry) => {
                const suggestion = workDoneSuggestion(entry);

                if (!suggestion) return [];
                const step = workDoneStep(entry, suggestion);

                return dismissed.has(step)
                  ? []
                  : [
                      <WorkDoneToast
                        key={entry.repositoryId}
                        mission={mission}
                        entry={entry}
                        suggestion={suggestion}
                        repository={repositories.find((item) => item.id === entry.repositoryId)}
                        prompt={missionPrompt}
                        onDismiss={() => {
                          dismiss(step);
                          input.current?.focus();
                        }}
                      />,
                    ];
              })}
            </ConversationToasts>
          )}
          <div className="relative">
            <HeldMessages
              threadId={threadId}
              messages={held}
              repositories={project?.repositories ?? noRepositories}
            />
            <TeaserFruit active={active} threadId={threadId} />
          </div>
          {archived ? (
            <ArchivedNotice
              mission={mission}
              active={active || stopping}
              stopping={stopping}
              stopReason={stopReason}
              onStop={stop}
            />
          ) : (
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
                placeholder={
                  active
                    ? `${answerer?.name ?? "The agent"} is working. Your messages reach it as it works.`
                    : answerer
                      ? `Message ${answerer.name}…`
                      : "Write a message…"
                }
                suggestion={suggestion.prompt}
                disabled={sending || !!thread.error}
                blocked={thread.loading}
                error={error}
                contextUsage={thread.contextUsage}
                controls={
                  <ModelSelector
                    value={
                      mission.agentAccountId
                        ? {
                            agentAccountId: mission.agentAccountId,
                            model: selection.model,
                          }
                        : null
                    }
                    traits={selection.traits}
                    onValueChange={(choice, _entry, traits) =>
                      setSelection({ model: choice.model, traits })
                    }
                    lockedAccountId={mission.agentAccountId}
                    placeholder="Account unavailable"
                    disabled={sending || !mission.agentAccountId}
                  />
                }
                submit={
                  active || stopping ? (
                    <>
                      {prompt.text.trim() && (
                        <PromptSubmit
                          label="Send message"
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
          )}
        </div>
      </div>
    </section>
  );
}
