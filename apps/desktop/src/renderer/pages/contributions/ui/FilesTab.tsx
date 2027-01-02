import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemTarget } from "@chef/client-runtime/forge-item-id";
import type { ForgeItemFile } from "@chef/domain";
import { useEffect, useId, useMemo, useState } from "react";

import { useWide } from "../lib/use-wide";
import { useReviewDrafts } from "../model/review-drafts";
import { useReadSections } from "../model/use-read-sections";
import { useReadingGuide } from "../model/use-reading-guide";
import { useReviewFindings } from "../model/use-review-findings";
import { useViewedFiles } from "../model/use-viewed-files";
import { FileSection } from "./FileSection";
import {
  AllFilesView,
  ChangedFileView,
  FilesModeView,
  FilesTabView,
  FindingLinkView,
  type FilesMode,
} from "./FilesTabView";
import { Guide, GuideMenu, GuideSteps } from "./Guide";
import { useItem, type PullRequestDetail } from "./item-context";

const listFrom = 760;
const splitFrom = 900;

export function FilesTab({ pullRequest }: { pullRequest: PullRequestDetail }) {
  const { itemId, detail, files: load, aiReviews, shown, openFile, clearShown } = useItem();
  const id = useId();
  const [host, listed] = useWide<HTMLDivElement>(listFrom);
  const [diffs, split] = useWide<HTMLDivElement>(splitFrom);
  const [mode, setMode] = useState<FilesMode>("all");
  const { viewed, setFileViewed } = useViewedFiles(itemId, pullRequest.headCommit);
  const drafts = useReviewDrafts(itemId);
  const { review, findings } = useReviewFindings(itemId, aiReviews.reviews);
  const [target] = useState(() => forgeItemTarget(detail));
  const reading = useReadingGuide(target);
  const { read, setSectionRead } = useReadSections(itemId);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [current, setCurrent] = useState<string>();
  const { loading, files, truncated, error } = load.load;
  const { timeline, provider, url } = detail;
  const { guide } = reading;
  const sections = guide?.sections ?? [];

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

  const onLines =
    review?.headCommit === pullRequest.headCommit
      ? findings.filter(({ standing }) => standing.type === "open" || standing.type === "mission")
      : [];

  const notesOf = (path: string) => ({
    threads: byFile.get(path)?.threads ?? [],
    drafts: byFile.get(path)?.drafts ?? [],
    review,
    findings: onLines.filter(({ finding }) => finding.path === path),
  });

  const sectionId = (index: number) => `${id}-file-${index}`;
  const isOpen = (path: string) => toggled.get(path) ?? !viewed.has(path);

  function toggle(path: string, open: boolean) {
    setToggled((previous) => new Map(previous).set(path, open));
  }

  function markViewed(path: string, seen: boolean) {
    setFileViewed(path, seen);
    toggle(path, !seen);
  }

  function markRead(sectionId: string, seen: boolean) {
    setSectionRead(sectionId, seen);

    if (!seen || guide?.headCommit !== pullRequest.headCommit) return;
    const unread = sections.filter((section) => section.id !== sectionId && !read.has(section.id));
    const pathsOf = (chosen: typeof sections) =>
      new Set(chosen.flatMap(({ content }) => content?.changes.map(({ path }) => path) ?? []));

    const left = pathsOf(unread);
    const unexplained = new Set(guide.unexplained.map(({ path }) => path));

    for (const path of pathsOf(sections.filter((section) => section.id === sectionId)))
      if (!left.has(path) && !unexplained.has(path)) markViewed(path, true);
  }

  useEffect(() => {
    if (!shown || !files) return;

    if (mode !== "all") {
      setMode("all");

      return;
    }

    const index = files.findIndex(({ path }) => path === shown.path);

    if (index === -1) {
      clearShown();

      return;
    }

    setCurrent(shown.path);
    setToggled((previous) => new Map(previous).set(shown.path, true));
    const section = document.getElementById(`${id}-file-${index}`);

    section?.scrollIntoView({ block: "start" });

    if (shown.findingId) return;
    section?.querySelector<HTMLElement>("[data-file-toggle]")?.focus({ preventScroll: true });
    clearShown();
  }, [shown, files, mode, id, clearShown]);

  const seen = files?.filter((file) => viewed.has(file.path)).length ?? 0;
  const findingLinks = (path: string) =>
    onLines
      .filter(({ finding }) => finding.path === path)
      .map(({ finding }) => (
        <FindingLinkView
          key={finding.id}
          severity={finding.severity}
          title={finding.title}
          onShow={() => openFile({ path, findingId: finding.id })}
        />
      ));

  const changedFile = (file: ForgeItemFile) => {
    const links = findingLinks(file.path);

    return (
      <ChangedFileView
        key={file.path}
        path={file.path}
        additions={file.additions}
        deletions={file.deletions}
        current={current === file.path}
        viewed={viewed.has(file.path)}
        onShow={() => openFile({ path: file.path })}
      >
        {links.length > 0 && links}
      </ChangedFileView>
    );
  };

  const steps = { id, guide, read, findings: onLines };

  return (
    <FilesTabView
      ref={host}
      sectionsRef={diffs}
      busy={mode === "all" ? loading : reading.loading}
      mode={<FilesModeView mode={mode} onModeChange={setMode} />}
      listLabel={mode === "all" ? "Changed files" : "Sections of the guide"}
      caption={
        mode === "all"
          ? files && `${seen} of ${files.length} viewed`
          : sections.length > 0
            ? `${sections.filter((section) => read.has(section.id)).length} of ${sections.length} read`
            : guide?.status === "running"
              ? "Planning the sections…"
              : "No guide yet"
      }
      list={
        listed && (mode === "all" ? (files?.map(changedFile) ?? []) : <GuideSteps {...steps} />)
      }
      menu={mode === "guide" && sections.length > 0 && <GuideMenu {...steps} />}
    >
      {mode === "all" ? (
        <AllFilesView
          busy={loading}
          seen={seen}
          total={files?.length}
          error={error}
          listed={listed}
          truncated={truncated}
          url={url}
          forgeName={forgeCopy(provider).name}
          onRetry={load.retry}
        >
          {files?.map((file, index) => (
            <FileSection
              key={file.path}
              id={sectionId(index)}
              file={file}
              open={isOpen(file.path)}
              viewed={viewed.has(file.path)}
              split={split}
              {...notesOf(file.path)}
              pullRequest={pullRequest}
              onOpenChange={(open) => toggle(file.path, open)}
              onViewedChange={(value) => markViewed(file.path, value)}
            />
          ))}
        </AllFilesView>
      ) : (
        <Guide
          id={id}
          target={target}
          pullRequest={pullRequest}
          reading={reading}
          read={read}
          split={split}
          notesOf={notesOf}
          onReadChange={markRead}
        />
      )}
    </FilesTabView>
  );
}
