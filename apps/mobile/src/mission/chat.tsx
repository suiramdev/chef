import { ellipsize } from "@chef/client-runtime/ellipsize";
import { messageMention } from "@chef/client-runtime/mentions";
import { quickReactions } from "@chef/client-runtime/reactions";
import { forkBlocker, rewindBlocker } from "@chef/client-runtime/rewind";
import type { ThreadMessage } from "@chef/client-runtime/thread-projection";
import {
  type AgentReference,
  type Mission,
  replyExcerptLimit,
  threadApprovalMode,
} from "@chef/domain";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FlatList } from "react-native";

import { useAttachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { modelLabel, traitsText, useModels } from "../model/models";
import { emptyPrompt, type Prompt, trimmed, withMention } from "../model/prompt";
import { useSend } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { openMission, setArchived } from "../model/use-mission-actions";
import { usePromptSuggestion } from "../model/use-prompt-suggestion";
import { useReactions } from "../model/use-reactions";
import type { ThreadState } from "../model/use-thread";
import { ApprovalPanel } from "../ui/approval-panel";
import { BotAvatar } from "../ui/avatar";
import { Compacting } from "../ui/compacting";
import { Composer } from "../ui/composer";
import { HeldMessages } from "../ui/held-messages";
import { type ModelChoice, ModelSheet } from "../ui/model-sheet";
import { ReactionBarView, ReactionOptionView } from "../ui/reactions-view";
import { toast } from "../ui/toast";
import { Transcript, type TranscriptRowBlock } from "../ui/transcript";
import {
  ArchivedNoticeView,
  ChatFooterView,
  MessageMenuView,
  MissionChatView,
  NoMessagesView,
  ReadOnlyNoticeView,
  RewindView,
} from "./chat-view";
import { LearnedChange } from "./learned-change";
import { RuleProposalCard } from "./rule-proposal";
import { WorkDone } from "./work-done";

const drafts = new Map<string, Prompt>();

const isActive = (status: ThreadState["status"]) =>
  status === "preparing" || status === "running" || status === "awaiting-approval";

function messagePlaceholder(owner: string | null, active: boolean): string {
  if (owner === null) return active ? "Steer…" : "Reply…";

  return active ? `Steer ${owner}` : `Message ${owner}`;
}

export function MissionChat({
  environment,
  mission,
  thread,
  owner,
  highlight,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly thread: ThreadState;
  readonly owner: (AgentReference & { readonly botId: string }) | null;
  readonly highlight: string | null;
}) {
  const { snapshot, key } = environment;
  const list = useRef<FlatList<TranscriptRowBlock>>(null);
  const [prompt, setPromptState] = useState(() => drafts.get(mission.id) ?? emptyPrompt);
  const [choice, setChoice] = useState<ModelChoice>({
    model: mission.model,
    traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
  });

  const [choosing, setChoosing] = useState(false);
  const [held, setHeld] = useState<ThreadMessage | null>(null);
  const [rewinding, setRewinding] = useState<ThreadMessage | null>(null);
  const [change, setChange] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const attachments = useAttachments(key);
  const catalog = useModels(environment);
  const { busy, pending, send } = useSend(key);
  const stop = useSend(key);
  const connected = environment.state === "connected";
  const operates = allows(environment, "operate");
  const archived = mission.archivedAt !== null;
  const active = isActive(thread.status);
  const account = snapshot?.agentAccounts.find((entry) => entry.id === mission.agentAccountId);
  const approval = thread.approvals[0];
  const asking = approval?.asker ?? "current-owner";
  const asker = asking === "current-owner" ? owner : asking === "assistant" ? null : asking;
  const askingBot = snapshot?.bots.find((entry) => entry.id === asker?.botId);

  const suggestion = usePromptSuggestion(
    environment,
    archived ? null : mission.id,
    thread,
    prompt.text === "",
  );

  const setPrompt = useCallback(
    (next: Prompt) => {
      drafts.set(mission.id, next);
      setPromptState(next);
    },
    [mission.id],
  );

  useEffect(() => {
    setChoice({
      model: mission.model,
      traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
    });
  }, [mission.effort, mission.effortAuto, mission.model]);

  const deliver = (written: Prompt, tag: string) =>
    send(
      {
        type: "send-message",
        missionId: mission.id,
        threadId: mission.id,
        prompt: written.text,
        context:
          tag === "send"
            ? attachments.contextOf(written.mentions)
            : { mentions: written.mentions, attachmentIds: [] },
        model: choice.model,
        effort: choice.traits.effort,
        effortAuto: choice.traits.auto && catalog.hasClassifier,
        approvalMode: snapshot ? threadApprovalMode(snapshot.threadSettings) : mission.approvalMode,
      },
      "thread-ack",
      { timeoutMs: 60_000, tag },
    );

  const submit = async () => {
    if (!(await deliver(trimmed(prompt), "send"))) return;
    suggestion.dismiss();
    setPrompt(emptyPrompt);
    attachments.clear();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const reply = (message: ThreadMessage) => {
    setPrompt(
      withMention(
        prompt,
        messageMention(
          {
            type: "message",
            messageId: message.messageId,
            role: message.role,
            excerpt: ellipsize(message.text.trim(), replyExcerptLimit),
          },
          message.role === "user" ? "you" : "the agent",
        ),
      ),
    );
  };

  const rewind = async (message: ThreadMessage) => {
    const done = await send(
      {
        type: "rewind-thread",
        missionId: mission.id,
        threadId: mission.id,
        messageId: message.messageId,
      },
      "thread-ack",
      { tag: "rewind" },
    );

    if (!done) return;
    setRewinding(null);

    if (message.role === "user")
      setPrompt({
        text: message.text,
        mentions: (message.context?.mentions ?? []).filter(
          ({ start, end, target }) => start < end && target.type !== "attachment",
        ),
      });
  };

  const fork = async (message: ThreadMessage) => {
    const forked = await send(
      {
        type: "fork-mission",
        missionId: mission.id,
        threadId: mission.id,
        messageId: message.messageId,
      },
      "mission-started",
      { tag: "fork", timeoutMs: 60_000 },
    );

    setHeld(null);

    if (forked) openMission(environmentParam(environment), forked.missionId);
  };

  const waiting = (snapshot?.heldMessages ?? []).filter((entry) => entry.threadId === mission.id);
  const reactions = useReactions(key, mission.id, mission.id, waiting);
  const reacts = operates && connected && !archived;

  const rewindBlocked = held
    ? rewindBlocker(account, { entries: thread.entries, active, connected }, held)
    : null;

  const forkBlocked = forkBlocker(account, { active, connected });
  const usage = thread.contextUsage;

  return (
    <MissionChatView
      onLatest={
        away ? () => list.current?.scrollToOffset({ offset: 0, animated: true }) : undefined
      }
      transcript={
        <Transcript
          listRef={list}
          environmentKey={key}
          snapshot={snapshot}
          missionId={mission.id}
          threadId={mission.id}
          thread={thread}
          owner={owner}
          active={active}
          highlight={highlight}
          onAway={setAway}
          onHold={setHeld}
          picked={reactions.picked}
          onCelebrated={reactions.celebrated}
          onReact={reacts ? reactions.react : undefined}
          onPrompt={(text) => void deliver({ text, mentions: [] }, "interface")}
          onOpenMission={(id) => openMission(environmentParam(environment), id)}
          onOpenRun={(runId) =>
            router.push({
              pathname: "/env/[environmentId]/mission/[missionId]/run",
              params: {
                environmentId: environmentParam(environment),
                missionId: mission.id,
                runId,
              },
            })
          }
          onOpenChange={setChange}
          renderProposal={(proposal) => (
            <RuleProposalCard environment={environment} proposal={proposal} />
          )}
          empty={<NoMessagesView />}
        />
      }
      footer={
        archived ? (
          <ArchivedNoticeView
            disabled={!connected || !operates}
            onRestore={() => void setArchived([{ key, mission }], false)}
          />
        ) : approval && operates && connected ? (
          <ChatFooterView>
            <ApprovalPanel
              key={approval.approvalId}
              environmentKey={key}
              missionId={mission.id}
              threadId={mission.id}
              approval={approval}
              agent={asker?.name ?? null}
              avatar={askingBot ? <BotAvatar bot={askingBot} size={24} /> : null}
              waiting={thread.approvals.length}
            />
          </ChatFooterView>
        ) : operates ? (
          <ChatFooterView>
            <Compacting environment={environment} threadId={mission.id} />
            <WorkDone
              environment={environment}
              mission={mission}
              finished={active ? null : thread.workDoneMessageId}
              disabled={!connected || busy || thread.loading || thread.error !== null}
              onAsk={(message) => void deliver(message, "work-done")}
            />
            <HeldMessages messages={waiting} />
            <Composer
              environment={environment}
              projectId={mission.projectId}
              mission={mission}
              prompt={prompt}
              onPrompt={setPrompt}
              attachments={attachments}
              placeholder={
                connected ? messagePlaceholder(owner?.name ?? null, active) : "Waiting to reconnect"
              }
              suggestion={suggestion.prompt}
              model={[modelLabel(catalog, choice.model), traitsText(choice.traits)]
                .filter(Boolean)
                .join(" · ")}
              onModel={() => setChoosing(true)}
              context={
                usage ? `${Math.round((usage.usedTokens / usage.contextWindow) * 100)}%` : null
              }
              working={active}
              stopping={stop.busy}
              onStop={() =>
                void stop.send(
                  { type: "cancel-run", missionId: mission.id, threadId: mission.id },
                  "thread-ack",
                )
              }
              sending={pending === "send"}
              disabled={!connected || thread.loading || thread.error !== null}
              onSend={() => void submit()}
              onSendAway={async (written, original) => {
                if (await deliver(trimmed(written), "send")) return;
                if (!drafts.get(mission.id)?.text.trim()) setPrompt(original);
              }}
            />
          </ChatFooterView>
        ) : (
          <ReadOnlyNoticeView />
        )
      }
    >
      <ModelSheet
        open={choosing}
        catalog={catalog}
        choice={choice}
        onClose={() => setChoosing(false)}
        onChange={setChoice}
      />
      <MessageMenuView
        open={held !== null}
        operates={operates}
        archived={archived}
        forkable={held?.role === "assistant" && !held.agentReply}
        forking={pending === "fork"}
        busy={busy}
        rewindBlocked={rewindBlocked}
        forkBlocked={forkBlocked}
        reactions={
          reacts && held?.complete && held.text.trim() ? (
            <ReactionBarView>
              {quickReactions.map(({ emoji, label }, index) => (
                <ReactionOptionView
                  key={emoji}
                  emoji={emoji}
                  label={label}
                  index={index}
                  reacted={held ? reactions.has(held, emoji) : false}
                  onPress={() => {
                    if (held) reactions.react(held, emoji);
                    setHeld(null);
                  }}
                />
              ))}
            </ReactionBarView>
          ) : null
        }
        onCopy={() => {
          if (held) void Clipboard.setStringAsync(held.text).then(() => toast("Copied"));
          setHeld(null);
        }}
        onReply={() => {
          if (held) reply(held);
          setHeld(null);
        }}
        onRewind={() => {
          setRewinding(held);
          setHeld(null);
        }}
        onFork={() => {
          if (held) void fork(held);
        }}
        onClose={() => setHeld(null)}
      />
      <RewindView
        open={rewinding !== null}
        from={rewinding?.role === "user" ? "prompt" : "response"}
        busy={pending === "rewind"}
        onRewind={() => rewinding && void rewind(rewinding)}
        onClose={() => setRewinding(null)}
      />
      <LearnedChange environment={environment} changeId={change} onClose={() => setChange(null)} />
    </MissionChatView>
  );
}
