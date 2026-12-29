import { forgeCopy } from "@chef/client-runtime/forge-copy";
import type { ForgeItemFile, ForgeItemTarget } from "@chef/domain";
import { useId, useMemo, useState } from "react";

import { useWide } from "../lib/use-wide";
import { useReviewDrafts } from "../model/review-drafts";
import { useItemFiles } from "../model/use-item-files";
import { useViewedFiles } from "../model/use-viewed-files";
import { FileSection } from "./FileSection";
import { ChangedFileView, FilesTabView } from "./FilesTabView";
import { useItem, type PullRequestDetail } from "./item-context";

const listFrom = 760;
const splitFrom = 900;

export function FilesTab({
  target,
  pullRequest,
}: {
  target: ForgeItemTarget;
  pullRequest: PullRequestDetail;
}) {
  const { itemId, detail } = useItem();
  const id = useId();
  const [host, listed] = useWide<HTMLDivElement>(listFrom);
  const [diffs, split] = useWide<HTMLDivElement>(splitFrom);
  const { load, retry } = useItemFiles(target, pullRequest.headCommit);
  const { viewed, setFileViewed } = useViewedFiles(itemId, pullRequest.headCommit);
  const drafts = useReviewDrafts(itemId);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [current, setCurrent] = useState<string>();
  const { files } = load;
  const { timeline, provider, url } = detail;
  const { name } = forgeCopy(provider);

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
        },
      ]),
    );
  }, [files, timeline, drafts]);

  const sectionId = (index: number) => `${id}-file-${index}`;
  const isOpen = (path: string) => toggled.get(path) ?? !viewed.has(path);

  function toggle(path: string, open: boolean) {
    setToggled((previous) => new Map(previous).set(path, open));
  }

  function markViewed(path: string, seen: boolean) {
    setFileViewed(path, seen);
    toggle(path, !seen);
  }

  function show(file: ForgeItemFile, index: number) {
    setCurrent(file.path);
    toggle(file.path, true);
    requestAnimationFrame(() => {
      const section = document.getElementById(sectionId(index));

      section?.scrollIntoView({ block: "start" });
      section?.querySelector<HTMLElement>("[data-file-toggle]")?.focus({ preventScroll: true });
    });
  }

  const seen = files?.filter((file) => viewed.has(file.path)).length ?? 0;

  return (
    <FilesTabView
      ref={host}
      sectionsRef={diffs}
      busy={load.loading}
      seen={seen}
      total={files?.length}
      error={load.error}
      truncated={load.truncated}
      url={url}
      forgeName={name}
      onRetry={retry}
      changedFiles={
        listed &&
        files?.map((file, index) => (
          <ChangedFileView
            key={file.path}
            path={file.path}
            additions={file.additions}
            deletions={file.deletions}
            current={current === file.path}
            viewed={viewed.has(file.path)}
            onShow={() => show(file, index)}
          />
        ))
      }
    >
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
          pullRequest={pullRequest}
          onOpenChange={(open) => toggle(file.path, open)}
          onViewedChange={(value) => markViewed(file.path, value)}
        />
      ))}
    </FilesTabView>
  );
}
