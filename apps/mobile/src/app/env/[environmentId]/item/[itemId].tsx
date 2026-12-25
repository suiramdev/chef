import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference, parseForgeItemId } from "@chef/client-runtime/forge-item-id";
import { startPrompt } from "@chef/client-runtime/forge-item-prompts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { botAvailableIn, type ForgeItemDetail } from "@chef/domain";
import { Option } from "effect";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Linking, Share, StyleSheet, View } from "react-native";

import { Checks } from "../../../../contributions/checks";
import { Conversation } from "../../../../contributions/conversation";
import { Details } from "../../../../contributions/details";
import { Files, ReviewSheet } from "../../../../contributions/files";
import {
  type ItemActions,
  projectOf,
  startMission,
  useForgeItem,
  useReview,
} from "../../../../contributions/forge";
import { MergeCard } from "../../../../contributions/merge-card";
import { itemLook, StateBadge } from "../../../../contributions/parts";
import { useNow } from "../../../../model/clock";
import { seedAgentPrompt } from "../../../../model/new-mission";
import { allows, liveBots, useEnvironment } from "../../../../model/use-environments";
import { BotAvatar } from "../../../../ui/avatar";
import { Button, IconButton, TabStrip } from "../../../../ui/controls";
import { LineCount } from "../../../../ui/diff-lines";
import { Empty, Loading, Problem } from "../../../../ui/feedback";
import { Field } from "../../../../ui/field";
import { Group, PlainRows, Row } from "../../../../ui/list";
import { NavBar, Screen } from "../../../../ui/screen";
import { Sheet } from "../../../../ui/sheet";
import { Txt } from "../../../../ui/text";
import { toast } from "../../../../ui/toast";

type Tab = "conversation" | "details" | "commits" | "checks" | "files";

type Open = "more" | "agents" | "edit" | "review" | null;

function EditSheet({
  detail,
  item,
  onClose,
}: {
  readonly detail: ForgeItemDetail;
  readonly item: ItemActions;
  readonly onClose: () => void;
}) {
  const [title, setTitle] = useState(detail.title);
  const [body, setBody] = useState(detail.body);

  return (
    <Sheet
      open
      title="Edit"
      onClose={onClose}
      footer={
        <Button
          label="Save"
          busy={item.pending === "edit"}
          disabled={item.busy || !title.trim()}
          onPress={() =>
            void item
              .act({ type: "edit", title: title.trim(), body })
              .then((done) => done && onClose())
          }
        />
      }
    >
      <View style={styles.form}>
        <Field label="Title" value={title} onChangeText={setTitle} />
        <Field label="Description" area value={body} onChangeText={setBody} />
      </View>
    </Sheet>
  );
}

export default function ItemScreen() {
  const params = useLocalSearchParams<{ environmentId: string; itemId: string }>();
  const environment = useEnvironment(params.environmentId);
  const target = useMemo(() => Option.getOrNull(parseForgeItemId(params.itemId)), [params.itemId]);
  const item = useForgeItem(environment, target);
  const drafts = useReview(params.itemId);
  const now = useNow();
  const [tab, setTab] = useState<Tab>("conversation");
  const [open, setOpen] = useState<Open>(null);
  const { detail } = item;

  if (!environment || !target)
    return (
      <Screen header={<NavBar title="Contribution" />}>
        <Empty icon="pull-request" title="Contribution not found" />
      </Screen>
    );

  const reference = forgeItemReference(target);

  if (!detail)
    return (
      <Screen header={<NavBar title={reference} subtitle={target.repository} />}>
        {item.error ? (
          <Problem message={item.error} onRetry={() => void item.refresh()} />
        ) : (
          <Loading label={`Loading ${reference}`} />
        )}
      </Screen>
    );

  const { pullRequest } = detail;
  const copy = forgeCopy(detail.provider);
  const noun = detail.kind === "issue" ? "issue" : copy.request;
  const look = itemLook({ ...detail, draft: pullRequest?.state === "draft" });
  const operates = allows(environment, "operate");
  const git = allows(environment, "git");
  const startable = operates && projectOf(environment, detail) !== null;
  const agents = liveBots(environment.snapshot).filter((bot) =>
    botAvailableIn(bot, detail.projectId),
  );

  const reviews = git && pullRequest && detail.state === "open" && detail.viewer.canComment;

  return (
    <Screen
      onRefresh={() => void item.refresh()}
      refreshing={item.loading}
      header={
        <NavBar
          title={reference}
          subtitle={detail.repository}
          actions={<IconButton icon="more" label="More actions" onPress={() => setOpen("more")} />}
        />
      }
      footer={
        tab === "files" && reviews ? (
          <Button
            label={drafts.length > 0 ? `Finish review (${drafts.length})` : "Finish review"}
            onPress={() => setOpen("review")}
          />
        ) : startable && detail.state === "open" ? (
          <View style={styles.actions}>
            <Button
              label={detail.kind === "issue" ? "Start a mission" : "Continue in a mission"}
              tone={detail.kind === "issue" ? "primary" : "secondary"}
              style={styles.fill}
              onPress={() => startMission(environment, detail, startPrompt(detail))}
            />
            {agents.length > 0 ? (
              <IconButton
                icon="handoff"
                label="Hand off to an agent"
                tone="filled"
                onPress={() => setOpen("agents")}
              />
            ) : null}
          </View>
        ) : undefined
      }
    >
      <View style={styles.head}>
        <Txt variant="heading">{detail.title}</Txt>
        <View style={styles.meta}>
          <StateBadge look={look} />
          <Txt variant="caption" tone="mutedForeground">
            {`${detail.author ?? "Someone"} · ${formatCompactRelativeTime(detail.updatedAt, now)}`}
          </Txt>
          {pullRequest ? (
            <LineCount additions={pullRequest.additions} deletions={pullRequest.deletions} />
          ) : null}
        </View>
        {pullRequest ? (
          <Txt variant="mono" tone="mutedForeground" numberOfLines={2}>
            {`${pullRequest.headBranch} → ${pullRequest.baseBranch}`}
          </Txt>
        ) : null}
      </View>
      {pullRequest ? (
        <MergeCard
          environment={environment}
          detail={detail}
          pullRequest={pullRequest}
          item={item}
          onChecks={() => setTab("checks")}
        />
      ) : null}
      <TabStrip<Tab>
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "conversation", label: "Conversation" },
          { id: "details", label: "Details" },
          ...(pullRequest
            ? ([
                { id: "files", label: "Files", count: pullRequest.changedFiles },
                { id: "checks", label: "Checks", count: pullRequest.checks.length },
                { id: "commits", label: "Commits", count: pullRequest.commitCount },
              ] as const)
            : []),
        ]}
      />
      {tab === "conversation" ? <Conversation detail={detail} item={item} now={now} /> : null}
      {tab === "details" ? (
        <View style={styles.part}>
          <Details environment={environment} detail={detail} item={item} />
        </View>
      ) : null}
      {tab === "files" && pullRequest ? (
        <Files
          environment={environment}
          detail={detail}
          pullRequest={pullRequest}
          item={item}
          itemId={params.itemId}
          now={now}
        />
      ) : null}
      {tab === "checks" && pullRequest ? (
        <Checks environment={environment} detail={detail} pullRequest={pullRequest} item={item} />
      ) : null}
      {tab === "commits" && pullRequest ? (
        <PlainRows>
          {pullRequest.commits.toReversed().map((commit) => (
            <Row
              key={commit.sha}
              icon="git-commit"
              title={commit.title}
              detail={[
                commit.sha.slice(0, 7),
                commit.author,
                formatCompactRelativeTime(commit.createdAt, now),
              ]
                .filter(Boolean)
                .join(" · ")}
              trail={commit.url ? "open" : undefined}
              onPress={commit.url ? () => void Linking.openURL(commit.url ?? "") : undefined}
            />
          ))}
        </PlainRows>
      ) : null}
      <Sheet
        open={open === "more"}
        title={`${reference} ${detail.title}`}
        onClose={() => setOpen(null)}
      >
        <Group>
          <Row
            icon="arrow-up-right"
            title={`Open on ${copy.name}`}
            onPress={() => {
              setOpen(null);
              void Linking.openURL(detail.url);
            }}
          />
          <Row
            icon="forward"
            title="Share"
            onPress={() => {
              setOpen(null);
              void Share.share({ message: detail.url });
            }}
          />
          <Row
            icon="clipboard"
            title="Copy link"
            onPress={() => {
              setOpen(null);
              void Clipboard.setStringAsync(detail.url).then(() => toast("Copied"));
            }}
          />
          {git && detail.viewer.canEdit ? (
            <Row icon="edit" title="Edit" onPress={() => setOpen("edit")} />
          ) : null}
          {git && detail.viewer.canEdit && detail.state !== "merged" ? (
            <Row
              title={detail.state === "open" ? `Close ${noun}` : `Reopen ${noun}`}
              icon={detail.state === "open" ? "failed" : "undo"}
              tone={detail.state === "open" ? "destructive" : "default"}
              onPress={() => {
                setOpen(null);
                void item.act({ type: "set-open", open: detail.state !== "open" });
              }}
            />
          ) : null}
        </Group>
      </Sheet>
      <Sheet open={open === "agents"} title="Hand off to" onClose={() => setOpen(null)}>
        <Group>
          {agents.map((bot) => (
            <Row
              key={bot.id}
              media={<BotAvatar bot={bot} size={36} />}
              title={bot.name}
              detail={bot.title}
              trail="forward"
              onPress={() => {
                setOpen(null);
                seedAgentPrompt(bot.id, startPrompt(detail));
                router.push({
                  pathname: "/env/[environmentId]/agent/[botId]",
                  params: { environmentId: params.environmentId, botId: bot.id },
                });
              }}
            />
          ))}
        </Group>
      </Sheet>
      {open === "edit" ? (
        <EditSheet detail={detail} item={item} onClose={() => setOpen(null)} />
      ) : null}
      {pullRequest ? (
        <ReviewSheet
          open={open === "review"}
          onClose={() => setOpen(null)}
          detail={detail}
          headCommit={pullRequest.headCommit}
          item={item}
          itemId={params.itemId}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  form: { paddingHorizontal: 16, gap: 16 },
  head: { paddingHorizontal: 16, paddingBottom: 8, gap: 6 },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  actions: { flexDirection: "row", alignItems: "center", gap: 10 },
  part: { paddingTop: 12 },
});
