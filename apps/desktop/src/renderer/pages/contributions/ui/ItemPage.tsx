import type { ForgeItemTarget } from "@chef/domain";
import { Alert, AlertAction, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { forgeItemReference, forgeItemSummary, parseForgeItemId } from "../../../shared/lib/forge";
import { plural } from "../../../shared/lib/plural";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { isOpenFinding } from "../lib/ai-review";
import { useWide } from "../lib/use-wide";
import { listPosition } from "../model/list-position";
import { useAiReviews } from "../model/use-ai-reviews";
import { useForgeItem } from "../model/use-forge-item";
import { AiReviewTab } from "./AiReviewTab";
import { ChecksTab } from "./ChecksTab";
import { CommitsTab } from "./CommitsTab";
import { Conversation } from "./Conversation";
import { EditItemDialog } from "./EditItemDialog";
import { FilesTab } from "./FilesTab";
import { FinishReview } from "./FinishReview";
import { ItemContext, useItem, type ItemTab } from "./item-context";
import { Ago, BranchName, itemNoun, ItemStateBadge, LineCounts, Person } from "./item-parts";
import { ItemDetails } from "./ItemDetails";
import { ItemTopBar } from "./ItemTopBar";
import { MergeCard } from "./MergeCard";
import { StartMission } from "./StartMission";

const wideFrom = 896;
const tabs: ReadonlyArray<ItemTab> = ["conversation", "commits", "checks", "files", "ai-review"];

function MissingItem() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconPullRequest />
        </EmptyMedia>
        <EmptyTitle>
          <h1>Nothing at this address</h1>
        </EmptyTitle>
        <EmptyDescription>This link doesn’t lead to a pull request or an issue.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/contributions" />}>
          Back to contributions
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function ItemMeta() {
  const { detail, now } = useItem();
  const { pullRequest, viewer } = detail;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted-foreground">
      <ItemStateBadge item={{ ...detail, draft: pullRequest?.state === "draft" }} />
      <Person name={detail.author} viewer={viewer.name} you />
      {pullRequest ? (
        <>
          <span>
            {`${detail.state === "merged" ? "merged" : "wants to merge"} ${plural(pullRequest.commitCount, "commit")} into`}
          </span>
          <BranchName name={pullRequest.baseBranch} />
          <span>from</span>
          <BranchName name={pullRequest.headBranch} />
        </>
      ) : (
        <>
          <Ago timestamp={detail.createdAt} now={now} verb="opened this" />
          <span aria-hidden="true">·</span>
          <span>{plural(detail.comments, "comment")}</span>
        </>
      )}
    </div>
  );
}

function ItemTabs() {
  const { detail, aiReviews } = useItem();
  const { pullRequest } = detail;

  if (!pullRequest) return null;

  const reviewed = aiReviews.reviews.find(({ status }) => status === "completed");

  const labels: Record<ItemTab, { label: string; count?: number }> = {
    conversation: { label: "Conversation", count: detail.comments },
    commits: { label: "Commits", count: pullRequest.commitCount },
    checks: {
      label: detail.provider === "gitlab" ? "Pipeline" : "Checks",
      count: pullRequest.checks.length,
    },
    files: { label: "Files", count: pullRequest.changedFiles },
    "ai-review": {
      label: "AI review",
      count: reviewed?.findings.filter(isOpenFinding).length,
    },
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <TabsList aria-label={`Views of this ${itemNoun(detail)}`}>
        {tabs.map((tab) => (
          <TabsTrigger key={tab} value={tab}>
            {labels[tab].label}
            {labels[tab].count !== undefined && (
              <span className="text-muted-foreground tabular-nums">{labels[tab].count}</span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      <LineCounts additions={pullRequest.additions} deletions={pullRequest.deletions} />
    </div>
  );
}

function Columns({ wide, children }: { wide: boolean; children: ReactNode }) {
  const {
    detail: { pullRequest },
  } = useItem();

  const main = (
    <div key="main" className="min-w-0 flex-1">
      {children}
    </div>
  );

  const aside = (
    <aside
      key="aside"
      aria-label="Details"
      className={`flex min-w-0 flex-col gap-3 ${wide ? "w-76 shrink-0" : ""}`}
    >
      {pullRequest && <MergeCard pullRequest={pullRequest} />}
      <ItemDetails collapsible={!wide} />
    </aside>
  );

  return (
    <div className={`flex min-w-0 ${wide ? "items-start gap-8" : "flex-col gap-5"}`}>
      {wide ? [main, aside] : [aside, main]}
    </div>
  );
}

function ItemContent({ target, wide }: { target: ForgeItemTarget; wide: boolean }) {
  const { detail, tab } = useItem();
  const { pullRequest } = detail;
  const [filesOpened, setFilesOpened] = useState(false);

  if (tab === "files" && !filesOpened) setFilesOpened(true);

  if (!pullRequest)
    return (
      <div className="px-6 pt-5 pb-16">
        <Columns wide={wide}>
          <Conversation />
        </Columns>
      </div>
    );

  return (
    <div className="px-6 pt-5 pb-16">
      <div hidden={tab === "files"}>
        <Columns wide={wide}>
          <TabsContent value="conversation" keepMounted>
            <Conversation />
          </TabsContent>
          <TabsContent value="commits">
            <CommitsTab pullRequest={pullRequest} />
          </TabsContent>
          <TabsContent value="checks">
            <ChecksTab pullRequest={pullRequest} />
          </TabsContent>
          <TabsContent value="ai-review" keepMounted>
            <AiReviewTab target={target} pullRequest={pullRequest} />
          </TabsContent>
        </Columns>
      </div>
      <TabsContent value="files" keepMounted={filesOpened}>
        <FilesTab target={target} pullRequest={pullRequest} />
      </TabsContent>
    </div>
  );
}

function LoadingItem() {
  return (
    <div role="status" className="flex flex-col gap-4 px-6 pt-5">
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-32" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}

function ItemView({ itemId, target }: { itemId: string; target: ForgeItemTarget }) {
  const { load, refresh, act } = useForgeItem(target);
  const aiReviews = useAiReviews(target);
  const now = useMinuteClock();
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef(false);
  const [body, wide] = useWide<HTMLDivElement>(wideFrom);
  const [position] = useState(() => listPosition(itemId));
  const [tab, setTab] = useState<ItemTab>("conversation");
  const [shownFile, setShownFile] = useState<{ path: string }>();
  const [editing, setEditing] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const { detail } = load;
  const summary = forgeItemSummary(itemId);
  const title = detail?.title ?? summary?.title ?? forgeItemReference(target);

  useEffect(() => {
    if (focused.current) return;
    focused.current = true;
    heading.current?.focus({ preventScroll: true });
  }, []);

  const openTab = useCallback((next: ItemTab, path?: string) => {
    if (path !== undefined) setShownFile({ path });
    setTab(next);
  }, []);

  const context = useMemo(
    () =>
      detail
        ? {
            itemId,
            detail,
            now,
            tab,
            act,
            aiReviews,
            shownFile,
            announce: setAnnouncement,
            openTab,
            refresh,
          }
        : null,
    [itemId, detail, now, tab, act, aiReviews, shownFile, openTab, refresh],
  );

  const page = (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(tabs.find((item) => item === value) ?? "conversation")}
      className="min-w-0"
    >
      <div className="min-w-0">
        <header className="flex min-w-0 flex-col gap-3 border-b px-6 pt-6 pb-3">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 flex-col gap-2.5">
              <h1
                ref={heading}
                tabIndex={-1}
                className="text-xl/snug font-semibold tracking-tight text-pretty wrap-break-word outline-none"
              >
                {title}
              </h1>
              {context ? <ItemMeta /> : load.loading && <Skeleton className="h-4 w-64" />}
            </div>
            {context && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <StartMission />
                {detail?.pullRequest && detail.state === "open" && detail.viewer.canComment && (
                  <FinishReview pullRequest={detail.pullRequest} />
                )}
              </div>
            )}
          </div>
          {context && <ItemTabs />}
        </header>
        {context ? <ItemContent target={target} wide={wide} /> : load.loading && <LoadingItem />}
      </div>
    </Tabs>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ItemTopBar
        target={target}
        url={detail?.url ?? summary?.url}
        position={position}
        loading={load.loading}
        onRefresh={() => void refresh()}
        onEdit={detail?.viewer.canEdit ? () => setEditing(true) : undefined}
      />
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <ScrollArea className="min-h-0 flex-1" aria-busy={load.loading}>
        <div ref={body} className="relative min-w-0">
          {load.error && (
            <div className="px-6 pt-4">
              <Alert variant="destructive" role="alert">
                <AlertDescription>
                  {detail
                    ? `Couldn’t refresh. Showing what was loaded last. ${load.error}`
                    : `Couldn’t load this ${itemNoun(target)}. ${load.error}`}
                </AlertDescription>
                <AlertAction>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={load.loading}
                    onClick={() => void refresh()}
                  >
                    Retry
                  </Button>
                </AlertAction>
              </Alert>
            </div>
          )}
          <ItemContext.Provider value={context}>
            {page}
            {context && <EditItemDialog open={editing} onOpenChange={setEditing} />}
          </ItemContext.Provider>
        </div>
      </ScrollArea>
    </div>
  );
}

export function ItemPage({ itemId }: { itemId: string }) {
  const target = useMemo(() => Option.getOrUndefined(parseForgeItemId(itemId)), [itemId]);

  return target ? <ItemView itemId={itemId} target={target} /> : <MissingItem />;
}
