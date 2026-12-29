import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemReference, parseForgeItemId } from "@chef/client-runtime/forge-item-id";
import { startPrompt } from "@chef/client-runtime/forge-item-prompts";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { botAvailableIn, type ForgeItemDetail } from "@chef/domain";
import { Option } from "effect";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Linking, Share } from "react-native";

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
import { itemLook } from "../../../../contributions/parts";
import { useNow } from "../../../../model/clock";
import { seedAgentPrompt } from "../../../../model/new-mission";
import { allows, liveBots, useEnvironment } from "../../../../model/use-environments";
import {
  CommitRowView,
  CommitsView,
  EditItemView,
  FinishReviewView,
  HandOffItemView,
  ItemDetailsPartView,
  ItemHeadView,
  ItemMenuView,
  ItemView,
  LoadingItemView,
  MissingItemView,
  StartItemView,
} from "../../../../screens/env/environmentId/item/itemId-view";
import { BotAvatar } from "../../../../ui/avatar";
import { TabStrip } from "../../../../ui/controls";
import { Row } from "../../../../ui/list";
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
    <EditItemView
      title={title}
      body={body}
      saving={item.pending === "edit"}
      disabled={item.busy || !title.trim()}
      onTitle={setTitle}
      onBody={setBody}
      onSave={() =>
        void item.act({ type: "edit", title: title.trim(), body }).then((done) => done && onClose())
      }
      onClose={onClose}
    />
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

  if (!environment || !target) return <MissingItemView />;

  const reference = forgeItemReference(target);

  if (!detail)
    return (
      <LoadingItemView
        reference={reference}
        repository={target.repository}
        error={item.error}
        onRetry={() => void item.refresh()}
      />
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
    <ItemView
      reference={reference}
      repository={detail.repository}
      refreshing={item.loading}
      onRefresh={() => void item.refresh()}
      onMore={() => setOpen("more")}
      footer={
        tab === "files" && reviews ? (
          <FinishReviewView comments={drafts.length} onFinish={() => setOpen("review")} />
        ) : startable && detail.state === "open" ? (
          <StartItemView
            kind={detail.kind === "issue" ? "issue" : "pull-request"}
            onStart={() => startMission(environment, detail, startPrompt(detail))}
            onHandOff={agents.length > 0 ? () => setOpen("agents") : undefined}
          />
        ) : undefined
      }
      head={
        <ItemHeadView
          title={detail.title}
          icon={look.icon}
          tone={look.tone}
          state={look.label}
          author={detail.author}
          updated={formatCompactRelativeTime(detail.updatedAt, now)}
          additions={pullRequest?.additions}
          deletions={pullRequest?.deletions}
          branches={
            pullRequest ? `${pullRequest.headBranch} → ${pullRequest.baseBranch}` : undefined
          }
        />
      }
      merge={
        pullRequest ? (
          <MergeCard
            environment={environment}
            detail={detail}
            pullRequest={pullRequest}
            item={item}
            onChecks={() => setTab("checks")}
          />
        ) : null
      }
      tabs={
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
      }
      sheets={
        <>
          <ItemMenuView
            open={open === "more"}
            title={`${reference} ${detail.title}`}
            forge={copy.name}
            noun={noun}
            closes={detail.state === "open"}
            onOpenWeb={() => {
              setOpen(null);
              void Linking.openURL(detail.url);
            }}
            onShare={() => {
              setOpen(null);
              void Share.share({ message: detail.url });
            }}
            onCopy={() => {
              setOpen(null);
              void Clipboard.setStringAsync(detail.url).then(() => toast("Copied"));
            }}
            onEdit={git && detail.viewer.canEdit ? () => setOpen("edit") : undefined}
            onToggleOpen={
              git && detail.viewer.canEdit && detail.state !== "merged"
                ? () => {
                    setOpen(null);
                    void item.act({ type: "set-open", open: detail.state !== "open" });
                  }
                : undefined
            }
            onClose={() => setOpen(null)}
          />
          <HandOffItemView open={open === "agents"} onClose={() => setOpen(null)}>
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
          </HandOffItemView>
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
        </>
      }
    >
      {tab === "conversation" ? <Conversation detail={detail} item={item} now={now} /> : null}
      {tab === "details" ? (
        <ItemDetailsPartView>
          <Details environment={environment} detail={detail} item={item} />
        </ItemDetailsPartView>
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
        <CommitsView>
          {pullRequest.commits.toReversed().map((commit) => (
            <CommitRowView
              key={commit.sha}
              title={commit.title}
              sha={commit.sha}
              author={commit.author}
              time={formatCompactRelativeTime(commit.createdAt, now)}
              onOpen={commit.url ? () => void Linking.openURL(commit.url ?? "") : undefined}
            />
          ))}
        </CommitsView>
      ) : null}
    </ItemView>
  );
}
