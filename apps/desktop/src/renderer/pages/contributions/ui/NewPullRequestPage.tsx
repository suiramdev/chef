import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { OwnerIcon } from "../../../features/select-owner";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { usePageTab } from "../../../shared/model";
import { useWide } from "../lib/use-wide";
import {
  missionBranches,
  mostRecentRepository,
  useForgeRepositories,
  type ProjectForgeRepository,
} from "../model/forge-repositories";
import { useComparison, type ComparisonLoad } from "../model/use-comparison";
import { forgeItemsChanged } from "../model/use-forge-items";
import { useItemMissions } from "../model/use-item-missions";
import { useRepositoryChoices } from "../model/use-repository-choices";
import { useWrittenDescription } from "../model/use-written-description";
import { ChoiceSection, labelsNamed } from "./ChoiceSection";
import {
  LabelsView,
  LabelView,
  MilestoneView,
  PeopleView,
  type ChoiceField,
} from "./ChoiceSectionView";
import {
  BranchesView,
  ChooseBranchesView,
  ComparingView,
  ComparisonView,
  FromMissionView,
  NewPullRequestDetailsView,
  NewPullRequestFormView,
  NewPullRequestPageView,
  NoRepositoryView,
  ProblemWithRetryView,
} from "./NewPullRequestPageView";
import { BranchOption, PickField } from "./PickField";

const wideFrom = 896;

type Picked = Record<ChoiceField, ReadonlyArray<string>>;

const nothingPicked: Picked = { reviewers: [], assignees: [], labels: [], milestone: [] };

function Comparison({
  load,
  base,
  head,
  onRetry,
}: {
  load: ComparisonLoad;
  base: string | null;
  head: string | null;
  onRetry(): void;
}) {
  const missionsOf = useItemMissions();

  if (load.status === "idle") return <ChooseBranchesView same={base !== null && base === head} />;

  if (load.status === "loading") return <ComparingView />;
  if (load.status === "error")
    return <ProblemWithRetryView message={load.message} onRetry={onRetry} />;

  const { commitCount, files, additions, deletions, unpublished, missionId } = load.comparison;
  const [mission] = missionsOf(missionId ? [missionId] : []);

  return (
    <ComparisonView
      base={base}
      head={head}
      commits={commitCount}
      files={files}
      additions={additions}
      deletions={deletions}
      unpublished={unpublished}
      mission={
        mission && (
          <FromMissionView
            missionId={mission.mission.id}
            name={mission.mission.name}
            agentIcon={mission.owner && <OwnerIcon owner={mission.owner} className="size-4" />}
          />
        )
      }
    />
  );
}

function NewPullRequestForm({
  repositories,
  initialRepository,
}: {
  repositories: ReadonlyArray<ProjectForgeRepository>;
  initialRepository: ProjectForgeRepository;
}) {
  const navigate = useNavigate();
  const pageTab = usePageTab();
  const { view } = useDesktopState();
  const [body, wide] = useWide<HTMLDivElement>(wideFrom);
  const [repositoryKey, setRepositoryKey] = useState(initialRepository.key);
  const [chosenBase, setBase] = useState<string>();
  const [chosenHead, setHead] = useState<string>();
  const [typedTitle, setTitle] = useState<string>();
  const [typedDescription, setDescription] = useState<string>();
  const [picked, setPicked] = useState(nothingPicked);
  const [creating, setCreating] = useState<"draft" | "ready">();
  const [error, setError] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const focused = useRef(false);
  const choices = useRepositoryChoices();
  const chosen = repositories.find(({ key }) => key === repositoryKey) ?? initialRepository;
  const { target } = chosen;
  const copy = forgeCopy(target.provider);
  const load = choices.load?.repository === chosen.key ? choices.load : undefined;
  const offered = load?.choices;
  const missions = missionBranches(view.status === "ready" ? view.snapshot.missions : [], chosen);

  const base = chosenBase ?? offered?.defaultBranch ?? null;
  const [recent] = [...missions.keys()].filter((branch) => branch !== base);
  const head = chosenHead ?? (base === null ? null : (recent ?? null));
  const { load: comparison, compare } = useComparison(target, base, head);
  const compared = comparison.status === "ready" ? comparison.comparison : undefined;
  const [onlyCommit] = compared?.commits ?? [];
  const suggestedTitle =
    (compared?.commitCount === 1 ? onlyCommit?.title : undefined) ??
    (head === null ? undefined : missions.get(head)?.name) ??
    "";

  const title = typedTitle ?? suggestedTitle;
  const description = typedDescription ?? offered?.template ?? "";
  const written = useWrittenDescription((text) => {
    setTitle(text.title);
    setDescription(text.body);
  });

  const branches = offered?.branches ?? [];
  const heads = [...new Set([...missions.keys(), ...branches])];
  const comparable = base !== null && head !== null && base !== head;
  const busy = creating !== undefined;
  const creatable =
    comparable && !busy && !written.writing && title.trim() !== "" && compared?.commitCount !== 0;

  const { read } = choices;
  const { provider, hostname, repository } = target;

  useEffect(() => {
    read({ provider, hostname, repository });
  }, [read, provider, hostname, repository]);

  useEffect(() => {
    if (focused.current) return;
    focused.current = true;
    heading.current?.focus({ preventScroll: true });
  }, []);

  function changeRepository(key: string) {
    if (key === repositoryKey) return;
    written.cancel();
    setRepositoryKey(key);
    setBase(undefined);
    setHead(undefined);
    setPicked(nothingPicked);
    setError(undefined);

    const [repositoryId] = repositories.find((item) => item.key === key)?.repositoryIds ?? [];

    void navigate({ to: "/contributions/new", search: { repositoryId }, replace: true });
  }

  const pick = (name: ChoiceField) => (names: ReadonlyArray<string>) =>
    setPicked((current) => ({ ...current, [name]: names }));

  async function create(draft: boolean) {
    if (!creatable || base === null || head === null) return;

    if (description.length > pullRequestDescriptionLimit)
      return setError(
        `Shorten the description to ${pullRequestDescriptionLimit.toLocaleString("en-US")} characters or fewer.`,
      );

    setCreating(draft ? "draft" : "ready");
    setError(undefined);

    try {
      const { item, problems } = await desktop.openPullRequest({
        type: "open-pull-request",
        repository: target,
        base,
        head,
        title: title.trim(),
        body: description,
        draft,
        reviewers: picked.reviewers,
        assignees: picked.assignees,
        labels: picked.labels,
        milestone: picked.milestone[0] ?? null,
      });

      forgeItemsChanged();

      for (const problem of problems) toast.warning(problem);

      void navigate({
        to: "/contributions/$itemId",
        params: { itemId: forgeItemId(item) },
        state: pageTab ? { replacesTab: pageTab } : {},
      });
    } catch (failure) {
      setError(userMessage(failure));
      setCreating(undefined);
    }
  }

  const details = (
    <NewPullRequestDetailsView wide={wide}>
      <ChoiceSection
        field="reviewers"
        names={picked.reviewers}
        target={target}
        choices={{ load, read }}
        onSave={pick("reviewers")}
      >
        {(names) => <PeopleView names={names} />}
      </ChoiceSection>
      <ChoiceSection
        field="assignees"
        names={picked.assignees}
        target={target}
        choices={{ load, read }}
        onSave={pick("assignees")}
      >
        {(names) => <PeopleView names={names} />}
      </ChoiceSection>
      <ChoiceSection
        field="labels"
        names={picked.labels}
        target={target}
        choices={{ load, read }}
        onSave={pick("labels")}
      >
        {(names) => (
          <LabelsView>
            {labelsNamed(names, offered?.labels ?? []).map(({ name, color }) => (
              <LabelView key={name} name={name} color={color} />
            ))}
          </LabelsView>
        )}
      </ChoiceSection>
      <ChoiceSection
        field="milestone"
        names={picked.milestone}
        target={target}
        choices={{ load, read }}
        onSave={pick("milestone")}
      >
        {([milestone]) => <MilestoneView name={milestone} />}
      </ChoiceSection>
    </NewPullRequestDetailsView>
  );

  const branchFields = (
    <BranchesView
      wide={wide}
      repository={
        <PickField
          label="Repository"
          placeholder="Choose a repository"
          search="Search repositories"
          empty="No repositories match."
          items={repositories.map(({ key }) => key)}
          value={chosen.key}
          disabled={busy}
          itemLabel={(key) =>
            repositories.find((item) => item.key === key)?.target.repository ?? key
          }
          onChange={changeRepository}
        />
      }
      from={
        <PickField
          label="From"
          placeholder="Choose a branch"
          search="Search branches"
          empty={load?.loading ? "Loading…" : "No branches match."}
          items={heads}
          value={head}
          disabled={busy}
          onChange={setHead}
        >
          {(branch) => <BranchOption branch={branch} missionName={missions.get(branch)?.name} />}
        </PickField>
      }
      into={
        <PickField
          label="Into"
          placeholder={load?.loading ? "Loading…" : "Choose a branch"}
          search="Search branches"
          empty={load?.loading ? "Loading…" : "No branches match."}
          items={branches}
          value={base}
          disabled={busy || !offered}
          onChange={setBase}
        >
          {(branch) => <BranchOption branch={branch} />}
        </PickField>
      }
    />
  );

  return (
    <NewPullRequestPageView
      bodyRef={body}
      headingRef={heading}
      wide={wide}
      provider={target.provider}
      repository={target.repository}
      request={copy.request}
    >
      <NewPullRequestFormView
        request={copy.request}
        branches={branchFields}
        comparison={
          load?.error ? (
            <ProblemWithRetryView
              message={`Couldn’t read ${target.repository}. ${load.error}`}
              onRetry={() => read(target)}
            />
          ) : (
            <Comparison load={comparison} base={base} head={head} onRetry={compare} />
          )
        }
        title={title}
        description={description}
        fromTemplate={Boolean(offered?.template) && description === offered?.template}
        writing={written.writing}
        writable={comparable && compared?.commitCount !== 0}
        undoable={written.canUndo}
        writingError={written.error}
        creating={creating}
        creatable={creatable}
        error={error}
        pageTab={pageTab}
        onTitleChange={setTitle}
        onDescriptionChange={setDescription}
        onWrite={() => {
          if (base !== null && head !== null)
            void written.write({
              repository: target,
              base,
              head,
              title: title.slice(0, 1024),
              body: description,
            });
        }}
        onWritingCancel={written.cancel}
        onUndo={written.undo}
        onCreate={(draft) => void create(draft)}
      />
      {details}
    </NewPullRequestPageView>
  );
}

export function NewPullRequestPage({ repositoryId }: { repositoryId: string | undefined }) {
  const { view } = useDesktopState();
  const repositories = useForgeRepositories();
  const initial =
    repositories.find(
      ({ repositoryIds }) => repositoryId !== undefined && repositoryIds.includes(repositoryId),
    ) ?? mostRecentRepository(repositories, view.status === "ready" ? view.snapshot.missions : []);

  return initial ? (
    <NewPullRequestForm repositories={repositories} initialRepository={initial} />
  ) : (
    <NoRepositoryView />
  );
}
