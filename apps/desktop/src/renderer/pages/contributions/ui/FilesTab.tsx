import type { ForgeItemFile, ForgeItemTarget } from "@chef/domain";
import { Alert, AlertAction, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconFile } from "@pixilui/icons/react/file";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { forgeCopy } from "../../../shared/lib/forge-copy";
import { isOpenFinding } from "../lib/ai-review";
import { useWide } from "../lib/use-wide";
import { useReviewDrafts } from "../model/review-drafts";
import { useItemFiles } from "../model/use-item-files";
import { useViewedFiles } from "../model/use-viewed-files";
import { FileSection } from "./FileSection";
import { useItem, type PullRequestDetail } from "./item-context";
import { LineCounts } from "./item-parts";

const listFrom = 760;
const splitFrom = 900;

export function FilesTab({
  target,
  pullRequest,
}: {
  target: ForgeItemTarget;
  pullRequest: PullRequestDetail;
}) {
  const { itemId, detail, aiReviews, shownFile } = useItem();
  const id = useId();
  const [host, listed] = useWide<HTMLDivElement>(listFrom);
  const [diffs, split] = useWide<HTMLDivElement>(splitFrom);
  const { load, retry } = useItemFiles(target, pullRequest.headCommit);
  const { viewed, setFileViewed } = useViewedFiles(itemId, pullRequest.headCommit);
  const drafts = useReviewDrafts(itemId);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [current, setCurrent] = useState<string>();
  const jumped = useRef<typeof shownFile>(undefined);
  const { files } = load;
  const { timeline, provider, url } = detail;
  const { name } = forgeCopy(provider);

  const review = aiReviews.reviews.find(({ status }) => status === "completed");
  const shownReview = review?.headCommit === pullRequest.headCommit ? review : undefined;

  const byFile = useMemo(() => {
    const threads = timeline.filter((entry) => entry.type === "thread");

    return new Map(
      files?.map((file) => [
        file.path,
        {
          threads: threads.filter(
            ({ path, side }) =>
              path === file.path || (side === "old" && path !== null && path === file.originalPath),
          ),
          drafts: drafts.filter((draft) => draft.path === file.path),
          findings: (shownReview?.findings ?? []).filter(
            (finding) => finding.path === file.path && isOpenFinding(finding),
          ),
        },
      ]),
    );
  }, [files, timeline, drafts, shownReview]);

  const sectionId = useCallback((index: number) => `${id}-file-${index}`, [id]);
  const isOpen = (path: string) => toggled.get(path) ?? !viewed.has(path);

  const toggle = useCallback((path: string, open: boolean) => {
    setToggled((previous) => new Map(previous).set(path, open));
  }, []);

  function markViewed(path: string, seen: boolean) {
    setFileViewed(path, seen);
    toggle(path, !seen);
  }

  const show = useCallback(
    (file: ForgeItemFile, index: number) => {
      setCurrent(file.path);
      toggle(file.path, true);
      requestAnimationFrame(() => {
        const section = document.getElementById(sectionId(index));

        section?.scrollIntoView({ block: "start" });
        section?.querySelector<HTMLElement>("[data-file-toggle]")?.focus({ preventScroll: true });
      });
    },
    [sectionId, toggle],
  );

  useEffect(() => {
    if (!files || jumped.current === shownFile) return;
    jumped.current = shownFile;
    const index = files.findIndex(({ path }) => path === shownFile?.path);
    const file = files[index];

    if (file) show(file, index);
  }, [files, shownFile, show]);

  const seen = files?.filter((file) => viewed.has(file.path)).length ?? 0;

  return (
    <div ref={host} aria-busy={load.loading} className="flex min-w-0 items-start gap-5">
      {files && listed && (
        <nav
          aria-label="Changed files"
          className="sticky top-4 flex max-h-svh w-58 shrink-0 flex-col gap-2 overflow-y-auto"
        >
          <p role="status" className="px-2 text-xs text-muted-foreground tabular-nums">
            {`${seen} of ${files.length} viewed`}
          </p>
          <ul className="flex flex-col">
            {files.map((file, index) => (
              <li key={file.path}>
                <button
                  type="button"
                  title={file.path}
                  aria-current={current === file.path || undefined}
                  className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-start text-sm outline-none hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-active"
                  onClick={() => show(file, index)}
                >
                  <IconFile aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span
                    className={`min-w-0 flex-1 truncate ${viewed.has(file.path) ? "text-muted-foreground" : ""}`}
                  >
                    {file.path.split("/").at(-1)}
                  </span>
                  <LineCounts additions={file.additions} deletions={file.deletions} />
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div ref={diffs} className="flex min-w-0 flex-1 flex-col gap-3">
        {load.error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>
              {files
                ? "Couldn’t refresh the files. Showing the last ones."
                : `Couldn’t load the files. ${load.error}`}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={retry}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        )}
        {files && !listed && (
          <p role="status" className="text-xs text-muted-foreground tabular-nums">
            {`${seen} of ${files.length} viewed`}
          </p>
        )}
        {!files && load.loading && (
          <div role="status" className="flex flex-col gap-3">
            <span className="sr-only">Loading the files…</span>
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        )}
        {files?.length === 0 && <p className="text-sm text-muted-foreground">No changed files.</p>}
        {files?.map((file, index) => (
          <FileSection
            key={file.path}
            id={sectionId(index)}
            file={file}
            open={isOpen(file.path)}
            viewed={viewed.has(file.path)}
            split={split}
            threads={byFile.get(file.path)?.threads ?? []}
            drafts={byFile.get(file.path)?.drafts ?? []}
            findings={byFile.get(file.path)?.findings ?? []}
            reviewId={shownReview?.id}
            pullRequest={pullRequest}
            onOpenChange={(open) => toggle(file.path, open)}
            onViewedChange={(value) => markViewed(file.path, value)}
          />
        ))}
        {load.truncated && (
          <p className="text-sm text-muted-foreground">
            {"Some files aren’t listed here. "}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-foreground underline underline-offset-4"
            >
              {`See them all on ${name}`}
            </a>
          </p>
        )}
      </div>
    </div>
  );
}
