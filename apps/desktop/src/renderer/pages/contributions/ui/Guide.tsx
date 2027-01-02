import {
  guideQuestionLimit,
  type AiReview,
  type ForgeItemFile,
  type ForgeItemTarget,
  type GuideChange as Change,
  type GuideSection as Section,
  type ReadingGuide,
} from "@chef/domain";
import { patchLines } from "@chef/domain/patch-lines";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { userMessage } from "../../../shared/api";
import { findingLine } from "../lib/ai-review";
import { useNearViewport } from "../lib/use-near-viewport";
import type { DraftComment } from "../model/review-drafts";
import type { GuideReading } from "../model/use-reading-guide";
import type { ReviewFinding } from "../model/use-review-findings";
import { FileChanges, type Place } from "./FileSection";
import { FileLoadingView } from "./FileSectionView";
import { FindingLinkView } from "./FilesTabView";
import { GuideDiagram } from "./GuideDiagram";
import {
  GuideChangeView,
  GuideHeaderView,
  GuideLoadingView,
  GuideMenuItemView,
  GuideMenuView,
  GuideNoticeView,
  GuideQuestionsView,
  GuideQuestionView,
  GuideSectionLoadingView,
  GuideSectionView,
  GuideStepView,
  GuideTextView,
  UnexplainedFileView,
  UnexplainedView,
} from "./GuideView";
import { useItem, type PullRequestDetail } from "./item-context";
import type { ThreadEntry } from "./ReviewThread";
import { StartGuide } from "./StartGuide";

type Steps = {
  id: string;
  guide: ReadingGuide | null;
  read: ReadonlySet<string>;
  findings: ReadonlyArray<ReviewFinding>;
};

type Notes = {
  threads: ReadonlyArray<ThreadEntry>;
  drafts: ReadonlyArray<DraftComment>;
  review: AiReview | undefined;
  findings: ReadonlyArray<ReviewFinding>;
};

const sectionElement = (id: string, index: number) => `${id}-section-${index}`;

function showSection(id: string, index: number) {
  const section = document.getElementById(sectionElement(id, index));

  section?.scrollIntoView({ block: "start" });
  section?.focus({ preventScroll: true });
}

function filesOf({ content }: Section): string | undefined {
  const paths = new Set(content?.changes.map(({ path }) => path));
  const [only] = paths;

  return paths.size > 1 ? `${paths.size} files` : only?.split("/").at(-1);
}

const findingsIn = (
  { content }: Section,
  findings: ReadonlyArray<ReviewFinding>,
): ReadonlyArray<ReviewFinding> =>
  findings.filter(({ finding }) =>
    content?.changes.some(
      ({ path, patch }) =>
        path === finding.path && findingLine(patchLines(patch), finding) !== undefined,
    ),
  );

export function GuideSteps({ id, guide, read, findings }: Steps) {
  const { openFile, detail } = useItem();
  const [current, setCurrent] = useState<string>();
  const onLines = guide?.headCommit === detail.pullRequest?.headCommit ? findings : [];
  const sections = guide?.sections ?? [];

  return (
    <>
      {sections.map((section, index) => {
        const links = findingsIn(section, onLines).map(({ finding }) => (
          <FindingLinkView
            key={finding.id}
            severity={finding.severity}
            title={finding.title}
            onShow={() => openFile({ path: finding.path, findingId: finding.id })}
          />
        ));

        return (
          <GuideStepView
            key={section.id}
            number={index + 1}
            title={section.title}
            files={filesOf(section)}
            read={read.has(section.id)}
            waiting={!section.content}
            current={current === section.id}
            onShow={() => {
              setCurrent(section.id);
              showSection(id, index);
            }}
          >
            {links.length > 0 && links}
          </GuideStepView>
        );
      })}
      {guide && guide.status === "completed" && guide.unexplained.length > 0 && (
        <GuideStepView
          number={sections.length + 1}
          title="Not explained"
          files={`${guide.unexplained.length} ${guide.unexplained.length === 1 ? "file" : "files"}`}
          current={current === "unexplained"}
          onShow={() => {
            setCurrent("unexplained");
            showSection(id, sections.length);
          }}
        />
      )}
    </>
  );
}

export function GuideMenu({ id, guide, read }: Steps) {
  const sections = guide?.sections ?? [];

  return (
    <GuideMenuView
      caption={`${sections.filter((section) => read.has(section.id)).length} of ${sections.length} read`}
    >
      {sections.map((section, index) => (
        <GuideMenuItemView
          key={section.id}
          number={index + 1}
          title={section.title}
          read={read.has(section.id)}
          waiting={!section.content}
          onShow={() => requestAnimationFrame(() => showSection(id, index))}
        />
      ))}
    </GuideMenuView>
  );
}

function GuideChange({
  change,
  current,
  split,
  notes,
  pullRequest,
}: {
  change: Change;
  current: boolean;
  split: boolean;
  notes: Notes;
  pullRequest: PullRequestDetail;
}) {
  const { detail, openFile } = useItem();
  const [section, near] = useNearViewport<HTMLElement>();
  const [writing, setWriting] = useState<Place>();
  const lines = useMemo(() => patchLines(change.patch), [change.patch]);
  const file = useMemo(
    (): ForgeItemFile => ({
      path: change.path,
      originalPath: change.originalPath,
      status: change.status,
      patch: change.patch === "" && change.status !== "renamed" ? null : change.patch,
      additions: lines.filter(({ kind }) => kind === "added").length,
      deletions: lines.filter(({ kind }) => kind === "removed").length,
    }),
    [change, lines],
  );

  const shown = lines.filter(({ kind }) => kind !== "removed");
  const [first] = shown;
  const last = shown.at(-1);

  return (
    <GuideChangeView
      ref={section}
      path={change.path}
      lines={
        first && last
          ? first.newNumber === last.newNumber
            ? `line ${first.newNumber}`
            : `lines ${first.newNumber}–${last.newNumber}`
          : undefined
      }
      onShowFile={current ? () => openFile({ path: change.path }) : undefined}
    >
      {near ? (
        <FileChanges
          file={file}
          split={split}
          excerpt
          canComment={current && detail.viewer.canComment && detail.state === "open"}
          threads={current ? notes.threads : []}
          drafts={current ? notes.drafts : []}
          review={notes.review}
          findings={current ? notes.findings : []}
          lines={lines}
          writing={writing}
          onWrite={setWriting}
          pullRequest={pullRequest}
        />
      ) : (
        <FileLoadingView />
      )}
    </GuideChangeView>
  );
}

function Questions({
  section,
  target,
  reading,
  answering,
}: {
  section: Section;
  target: ForgeItemTarget;
  reading: GuideReading;
  answering: boolean;
}) {
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();

  async function ask() {
    if (asking || answering || !question.trim()) return;
    setAsking(true);
    setError(undefined);

    try {
      await reading.run({
        type: "ask-reading-guide",
        item: target,
        sectionId: section.id,
        question,
      });

      setQuestion("");
    } catch (failure) {
      setError(`Your question wasn’t sent. ${userMessage(failure)}`);
    } finally {
      setAsking(false);
    }
  }

  return (
    <GuideQuestionsView
      title={section.title}
      question={question}
      questionLimit={guideQuestionLimit}
      busy={asking}
      disabled={answering}
      error={error}
      onQuestionChange={setQuestion}
      onAsk={() => void ask()}
    >
      {section.questions.length > 0 &&
        section.questions.map((asked) => (
          <GuideQuestionView
            key={asked.id}
            question={asked.text}
            answer={asked.answer}
            error={asked.error}
          />
        ))}
    </GuideQuestionsView>
  );
}

function GuideNotice({
  guide,
  outdated,
  target,
  reading,
}: {
  guide: ReadingGuide;
  outdated: boolean;
  target: ForgeItemTarget;
  reading: GuideReading;
}) {
  const { detail } = useItem();
  const [acting, setActing] = useState(false);
  const { sections, status } = guide;
  const next = sections.findIndex(({ content }) => content === null) + 1;

  async function act(command: Parameters<GuideReading["run"]>[0]) {
    setActing(true);

    try {
      await reading.run(command);
    } catch (failure) {
      toast.error("The guide didn’t change", { description: userMessage(failure) });
    } finally {
      setActing(false);
    }
  }

  if (status === "running")
    return (
      <GuideNoticeView
        busy
        action="Stop"
        acting={acting}
        onAction={() => void act({ type: "stop-reading-guide", item: target })}
      >
        {sections.length === 0
          ? "Reading the changes and planning the sections…"
          : next === 0
            ? "Checking what changed…"
            : `Writing section ${next} of ${sections.length}…`}
      </GuideNoticeView>
    );

  const write =
    detail.state === "open"
      ? () =>
          void act({
            type: "write-reading-guide",
            item: target,
            writer: guide.writer,
            again: false,
          })
      : undefined;

  if (status !== "completed")
    return (
      <GuideNoticeView
        problem={status === "failed"}
        action={write && "Continue"}
        acting={acting}
        onAction={write}
      >
        {guide.message ?? "The guide isn’t finished."}
      </GuideNoticeView>
    );

  return outdated ? (
    <GuideNoticeView action={write && "Update it"} acting={acting} onAction={write}>
      New commits arrived. Updating keeps the sections whose code didn’t change.
    </GuideNoticeView>
  ) : null;
}

export function Guide({
  id,
  target,
  pullRequest,
  reading,
  read,
  split,
  notesOf,
  onReadChange,
}: {
  id: string;
  target: ForgeItemTarget;
  pullRequest: PullRequestDetail;
  reading: GuideReading;
  read: ReadonlySet<string>;
  split: boolean;
  notesOf(path: string): Notes;
  onReadChange(sectionId: string, read: boolean): void;
}) {
  const { detail, now, openFile } = useItem();
  const [again, setAgain] = useState(false);
  const { guide, loading, error, retry } = reading;

  if (error && !guide)
    return (
      <GuideNoticeView problem action="Retry" acting={loading} onAction={retry}>
        {`Couldn’t load the guide. ${error}`}
      </GuideNoticeView>
    );

  if (loading && !guide) return <GuideLoadingView />;
  if (!guide) return <StartGuide target={target} reading={reading} />;
  if (again) return <StartGuide target={target} reading={reading} onDone={() => setAgain(false)} />;

  const { sections, unexplained, status } = guide;
  const running = status === "running";
  const current = guide.headCommit === pullRequest.headCommit;
  const next = sections.find(({ content }) => content === null);
  const answering =
    running ||
    sections.some(({ questions }) =>
      questions.some(({ answer, error: failed }) => answer === null && failed === null),
    );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <GuideHeaderView
        commit={guide.headCommit}
        timestamp={running ? null : guide.writtenAt}
        now={now}
        outdated={!current && !running}
        onAgain={!answering && detail.state === "open" ? () => setAgain(true) : undefined}
      >
        <GuideNotice guide={guide} outdated={!current} target={target} reading={reading} />
      </GuideHeaderView>
      {sections.map((section, index) => (
        <GuideSectionView
          key={section.id}
          id={sectionElement(id, index)}
          number={index + 1}
          title={section.title}
          read={read.has(section.id)}
          onReadChange={section.content ? (value) => onReadChange(section.id, value) : undefined}
        >
          {section.content ? (
            <>
              <GuideTextView text={section.content.text} />
              {section.content.diagram && <GuideDiagram diagram={section.content.diagram} />}
              {section.content.changes.map((change) => (
                <GuideChange
                  key={`${change.path}:${change.patch}`}
                  change={change}
                  current={current}
                  split={split}
                  notes={notesOf(change.path)}
                  pullRequest={pullRequest}
                />
              ))}
              <Questions
                section={section}
                target={target}
                reading={reading}
                answering={answering}
              />
            </>
          ) : (
            <GuideSectionLoadingView writing={running && section === next} />
          )}
        </GuideSectionView>
      ))}
      {status === "completed" && unexplained.length > 0 && (
        <GuideSectionView
          id={sectionElement(id, sections.length)}
          number={sections.length + 1}
          title="Not explained"
        >
          <UnexplainedView>
            {unexplained.map((file) => (
              <UnexplainedFileView
                key={file.path}
                path={file.path}
                additions={file.additions}
                deletions={file.deletions}
                onShow={() => openFile({ path: file.path })}
              />
            ))}
          </UnexplainedView>
        </GuideSectionView>
      )}
    </div>
  );
}
