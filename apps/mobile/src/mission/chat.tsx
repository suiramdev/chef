import { forkBlocker, rewindBlocker } from "@chef/client-runtime/rewind";
import type { ThreadMessage } from "@chef/client-runtime/thread-projection";
import {
  type AgentReference,
  botAvatar,
  defaultAgentName,
  type Mission,
  piAvatar,
  replyExcerptLimit,
  threadApprovalMode,
} from "@chef/domain";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed } from "../lib/theme";
import { useAttachments } from "../model/attachments";
import type { EnvironmentView } from "../model/environments";
import { modelLabel, traitsText, useModels } from "../model/models";
import { emptyPrompt, insertMention, type Prompt, trimmed } from "../model/prompt";
import { useSend } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { openMission, setArchived } from "../model/use-mission-actions";
import type { ThreadState } from "../model/use-thread";
import { AboveKeyboard } from "../ui/above-keyboard";
import { ApprovalPanel } from "../ui/approval-panel";
import { AvatarImage } from "../ui/avatar";
import { Compacting } from "../ui/compacting";
import { Composer } from "../ui/composer";
import { Button, IconButton } from "../ui/controls";
import { Banner, Empty } from "../ui/feedback";
import { HeldMessages } from "../ui/held-messages";
import { Group, Row } from "../ui/list";
import { type ModelChoice, ModelSheet } from "../ui/model-sheet";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toast } from "../ui/toast";
import { Transcript, type TranscriptRowBlock } from "../ui/transcript";
import { LearnedChange } from "./learned-change";

const drafts = new Map<string, Prompt>();

const isActive = (status: ThreadState["status"]) =>
  status === "preparing" || status === "running" || status === "awaiting-approval";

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
  const styles = useStyles();
  const insets = useSafeAreaInsets();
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
  const name = owner?.name ?? defaultAgentName;
  const bot = snapshot?.bots.find((entry) => entry.id === owner?.botId);
  const avatar = bot ? botAvatar(bot) : piAvatar;
  const approval = thread.approvals[0];

  const setPrompt = (next: Prompt) => {
    drafts.set(mission.id, next);
    setPromptState(next);
  };

  useEffect(() => {
    setChoice({
      model: mission.model,
      traits: { effort: mission.effort, auto: mission.effortAuto ?? false },
    });
  }, [mission.effort, mission.effortAuto, mission.model]);

  const deliver = (written: Prompt, attachmentIds: ReadonlyArray<string>, tag: string) =>
    send(
      {
        type: "send-message",
        missionId: mission.id,
        threadId: mission.id,
        prompt: written.text,
        context: { mentions: written.mentions, attachmentIds },
        model: choice.model,
        effort: choice.traits.effort,
        effortAuto: choice.traits.auto && catalog.hasClassifier,
        approvalMode: snapshot ? threadApprovalMode(snapshot.threadSettings) : mission.approvalMode,
      },
      "thread-ack",
      { timeoutMs: 60_000, tag },
    );

  const submit = async () => {
    if (!(await deliver(trimmed(prompt), attachments.ids, "send"))) return;
    setPrompt(emptyPrompt);
    attachments.clear();
    list.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const reply = (message: ThreadMessage) => {
    const lead = prompt.text && !/\s$/.test(prompt.text) ? `${prompt.text} ` : prompt.text;
    const excerpt = message.text.trim().slice(0, replyExcerptLimit);

    setPrompt(
      insertMention(
        { ...prompt, text: lead },
        { start: lead.length, end: lead.length },
        message.role === "user" ? "↩ you" : "↩ the agent",
        { type: "message", messageId: message.messageId, role: message.role, excerpt },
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

  const rewindBlocked = held
    ? rewindBlocker(account, { entries: thread.entries, active, connected }, held)
    : null;

  const forkBlocked = forkBlocker(account, { active, connected });
  const usage = thread.contextUsage;
  const waiting = (snapshot?.heldMessages ?? []).filter((entry) => entry.threadId === mission.id);

  return (
    <AboveKeyboard style={styles.fill}>
      <View style={styles.fill}>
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
          onPrompt={(text) => void deliver({ text, mentions: [] }, [], "interface")}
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
          empty={
            <Empty
              icon="chat"
              title="No messages yet"
              detail="Send a message to continue this conversation."
            />
          }
        />
        {away ? (
          <View style={styles.latest}>
            <IconButton
              icon="arrow-down"
              label="Jump to latest"
              tone="solid"
              onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
            />
          </View>
        ) : null}
      </View>
      {archived ? (
        <View style={[styles.notice, { paddingBottom: insets.bottom + 12 }]}>
          <Banner
            icon="archive"
            title="This mission is archived"
            detail="Restore it to write to the agent."
            action={
              <Button
                label="Restore"
                size="sm"
                disabled={!connected || !operates}
                onPress={() => void setArchived([{ key, mission }], false)}
              />
            }
          />
        </View>
      ) : approval && operates && connected ? (
        <View style={{ paddingBottom: insets.bottom + 6 }}>
          <ApprovalPanel
            key={approval.approvalId}
            environmentKey={key}
            missionId={mission.id}
            threadId={mission.id}
            approval={approval}
            agent={name}
            avatar={<AvatarImage avatar={avatar} size={34} />}
            waiting={thread.approvals.length}
          />
        </View>
      ) : operates ? (
        <View style={{ paddingBottom: insets.bottom }}>
          <Compacting environment={environment} threadId={mission.id} />
          <HeldMessages messages={waiting} />
          <Composer
            environment={environment}
            projectId={mission.projectId}
            mission={mission}
            prompt={prompt}
            onPrompt={setPrompt}
            attachments={attachments}
            placeholder={
              connected
                ? active
                  ? `Write to steer ${name} while it works`
                  : `Message ${name}`
                : "You can write once it reconnects"
            }
            lead={<AvatarImage avatar={avatar} size={24} />}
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
          />
        </View>
      ) : (
        <View style={[styles.notice, { paddingBottom: insets.bottom + 12 }]}>
          <Banner
            icon="lock"
            title="This phone can only read"
            detail="Pair it again with Operate access to write to agents."
          />
        </View>
      )}
      <ModelSheet
        open={choosing}
        catalog={catalog}
        choice={choice}
        onClose={() => setChoosing(false)}
        onChange={setChoice}
      />
      <Sheet open={held !== null} onClose={() => setHeld(null)}>
        <Group>
          <Row
            icon="clipboard"
            title="Copy"
            onPress={() => {
              if (held) void Clipboard.setStringAsync(held.text).then(() => toast("Copied"));
              setHeld(null);
            }}
          />
          {archived || !operates ? null : (
            <Row
              icon="reply"
              title="Reply"
              onPress={() => {
                if (held) reply(held);
                setHeld(null);
              }}
            />
          )}
        </Group>
        {operates ? (
          <>
            <View style={styles.gap} />
            <Group>
              {archived ? null : (
                <Row
                  icon="rewind"
                  title="Rewind to here"
                  detail={rewindBlocked ?? "Removes what came after. File changes stay."}
                  tone={rewindBlocked ? "dim" : "default"}
                  onPress={
                    rewindBlocked
                      ? undefined
                      : () => {
                          setRewinding(held);
                          setHeld(null);
                        }
                  }
                />
              )}
              {held?.role === "assistant" && !held.agentReply ? (
                <Row
                  icon="git-fork"
                  title={pending === "fork" ? "Creating the fork…" : "Fork to a new mission"}
                  detail={forkBlocked ?? "Keeps this one as it is"}
                  tone={forkBlocked || busy ? "dim" : "default"}
                  onPress={forkBlocked || busy ? undefined : () => void fork(held)}
                />
              ) : null}
            </Group>
          </>
        ) : null}
      </Sheet>
      <Sheet
        open={rewinding !== null}
        title="Rewind the conversation?"
        onClose={() => setRewinding(null)}
        footer={
          <Button
            label="Rewind"
            busy={pending === "rewind"}
            onPress={() => rewinding && void rewind(rewinding)}
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          {rewinding?.role === "user"
            ? "Removes this prompt and everything after it. The prompt goes back to the message box."
            : "Removes everything after this response."}{" "}
          File changes stay. This can’t be undone.
        </Txt>
      </Sheet>
      <LearnedChange environment={environment} changeId={change} onClose={() => setChange(null)} />
    </AboveKeyboard>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    fill: { flex: 1 },
    latest: { position: "absolute", bottom: 8, alignSelf: "center" },
    notice: { paddingHorizontal: 16, paddingTop: 10 },
    gap: { height: 12 },
    words: { paddingHorizontal: 20, paddingBottom: 8 },
  }),
);
