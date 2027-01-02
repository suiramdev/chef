import { forgeItemReference, parseForgeItemId } from "@chef/client-runtime/forge-item-id";
import { forgeItemSummary } from "@chef/client-runtime/forge-item-summaries";
import type { ForgeItemTarget } from "@chef/domain";
import { Option } from "effect";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useWide } from "../lib/use-wide";
import { listPosition } from "../model/list-position";
import { useAiReviews } from "../model/use-ai-reviews";
import { useForgeItem } from "../model/use-forge-item";
import { useItemFiles } from "../model/use-item-files";
import { ChecksTab } from "./ChecksTab";
import { CommitsTab } from "./CommitsTab";
import { Conversation } from "./Conversation";
import { EditItemDialog } from "./EditItemDialog";
import { FilesTab } from "./FilesTab";
import {
  ItemContext,
  useItem,
  type ItemContextValue,
  type ItemTab,
  type ReviewPanel,
  type ShownFile,
} from "./item-context";
import { itemNoun } from "./item-parts";
import { ItemDetails } from "./ItemDetails";
import {
  IssueContentView,
  IssueMetaView,
  ItemMainView,
  ItemMetaView,
  ItemPageView,
  ItemTabsView,
  MissingItemView,
  RequestContentView,
  RequestMetaView,
} from "./ItemPageView";
import { ItemTopBar } from "./ItemTopBar";
import { MergeCard } from "./MergeCard";
import { ReviewButton } from "./ReviewButton";
import { StartMission } from "./StartMission";

const wideFrom = 896;

function ItemMeta() {
  const { detail, now } = useItem();
  const { pullRequest, viewer } = detail;

  return (
    <ItemMetaView
      kind={detail.kind}
      state={detail.state}
      draft={pullRequest?.state === "draft"}
      author={detail.author}
      viewer={viewer.name}
    >
      {pullRequest ? (
        <RequestMetaView
          merged={detail.state === "merged"}
          commits={pullRequest.commitCount}
          baseBranch={pullRequest.baseBranch}
          headBranch={pullRequest.headBranch}
        />
      ) : (
        <IssueMetaView timestamp={detail.createdAt} now={now} comments={detail.comments} />
      )}
    </ItemMetaView>
  );
}

function ItemTabs() {
  const { detail } = useItem();
  const { pullRequest } = detail;

  if (!pullRequest) return null;

  return (
    <ItemTabsView
      noun={itemNoun(detail)}
      checksLabel={detail.provider === "gitlab" ? "Pipeline" : "Checks"}
      comments={detail.comments}
      commits={pullRequest.commitCount}
      checks={pullRequest.checks.length}
      files={pullRequest.changedFiles}
      additions={pullRequest.additions}
      deletions={pullRequest.deletions}
    />
  );
}

function ItemContent({ wide }: { wide: boolean }) {
  const { detail, tab } = useItem();
  const { pullRequest } = detail;
  const [filesOpened, setFilesOpened] = useState(false);

  if (tab === "files" && !filesOpened) setFilesOpened(true);

  const aside = (
    <>
      {pullRequest && <MergeCard pullRequest={pullRequest} />}
      <ItemDetails collapsible={!wide} />
    </>
  );

  if (!pullRequest)
    return (
      <IssueContentView wide={wide} aside={aside}>
        <Conversation />
      </IssueContentView>
    );

  return (
    <RequestContentView
      tab={tab}
      wide={wide}
      aside={aside}
      conversation={<Conversation />}
      commits={<CommitsTab pullRequest={pullRequest} />}
      checks={<ChecksTab pullRequest={pullRequest} />}
      files={<FilesTab pullRequest={pullRequest} />}
      filesOpened={filesOpened}
    />
  );
}

function ItemView({ itemId, target }: { itemId: string; target: ForgeItemTarget }) {
  const { load, refresh, act } = useForgeItem(target);
  const now = useMinuteClock();
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef(false);
  const [body, wide] = useWide<HTMLDivElement>(wideFrom);
  const [position] = useState(() => listPosition(itemId));
  const [tab, setTab] = useState<ItemTab>("conversation");
  const [editing, setEditing] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [reviewPanel, setReviewPanel] = useState<ReviewPanel | null>(null);
  const [shown, setShown] = useState<ShownFile>();
  const reviewCardId = useId();
  const aiReviews = useAiReviews(target);
  const { detail } = load;
  const needsFiles =
    tab === "files" || aiReviews.reviews.some(({ findings }) => findings.length > 0);

  const files = useItemFiles(target, needsFiles ? detail?.pullRequest?.headCommit : undefined);
  const summary = forgeItemSummary(itemId);
  const title = detail?.title ?? summary?.title ?? forgeItemReference(target);

  useEffect(() => {
    if (focused.current) return;
    focused.current = true;
    heading.current?.focus({ preventScroll: true });
  }, []);

  const context = useMemo<ItemContextValue | null>(
    () =>
      detail
        ? {
            itemId,
            detail,
            now,
            tab,
            act,
            refresh,
            aiReviews,
            files,
            shown,
            reviewPanel,
            reviewCardId,
            announce: setAnnouncement,
            openTab: setTab,
            openFile: (file) => {
              setTab("files");
              setShown({ ...file });
            },
            clearShown: () => setShown(undefined),
            openReview: () => {
              setTab("conversation");
              requestAnimationFrame(() => {
                const card = document.getElementById(reviewCardId);

                card?.scrollIntoView({ block: "start" });
                card?.focus({ preventScroll: true });
              });
            },
            setReviewPanel,
          }
        : null,
    [itemId, detail, now, tab, act, refresh, aiReviews, files, shown, reviewPanel, reviewCardId],
  );

  return (
    <ItemPageView
      bodyRef={body}
      announcement={announcement}
      loading={load.loading}
      error={
        load.error &&
        (detail
          ? `Couldn’t refresh. Showing what was loaded last. ${load.error}`
          : `Couldn’t load this ${itemNoun(target)}. ${load.error}`)
      }
      onRetry={() => void refresh()}
      topBar={
        <ItemTopBar
          target={target}
          url={detail?.url ?? summary?.url}
          position={position}
          loading={load.loading}
          onRefresh={() => void refresh()}
          onEdit={detail?.viewer.canEdit ? () => setEditing(true) : undefined}
        />
      }
    >
      <ItemContext.Provider value={context}>
        <ItemMainView
          headingRef={heading}
          title={title}
          loading={load.loading}
          tab={tab}
          onTabChange={setTab}
          meta={context ? <ItemMeta /> : undefined}
          actions={
            context && (
              <>
                <StartMission />
                {detail?.pullRequest && detail.state === "open" && (
                  <ReviewButton pullRequest={detail.pullRequest} />
                )}
              </>
            )
          }
          tabList={context && <ItemTabs />}
        >
          {context ? <ItemContent wide={wide} /> : undefined}
        </ItemMainView>
        {context && <EditItemDialog open={editing} onOpenChange={setEditing} />}
      </ItemContext.Provider>
    </ItemPageView>
  );
}

export function ItemPage({ itemId }: { itemId: string }) {
  const target = useMemo(() => Option.getOrUndefined(parseForgeItemId(itemId)), [itemId]);

  return target ? <ItemView itemId={itemId} target={target} /> : <MissingItemView />;
}
