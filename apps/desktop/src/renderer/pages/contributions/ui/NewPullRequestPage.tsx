import { pullRequestDescriptionLimit } from "@chef/protocol";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { Input } from "@chef/ui/components/input";
import { Label } from "@chef/ui/components/label";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Spinner } from "@chef/ui/components/spinner";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconArrowLeft } from "@pixilui/icons/react/arrow-left";
import { IconArrowRight } from "@pixilui/icons/react/arrow-right";
import { IconPullRequest } from "@pixilui/icons/react/pull-request";
import { IconUndo } from "@pixilui/icons/react/undo";
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";

import { OwnerIcon } from "../../../features/select-owner";
import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { forgeItemId } from "../../../shared/lib/forge";
import { forgeCopy } from "../../../shared/lib/forge-copy";
import { plural } from "../../../shared/lib/plural";
import { usePageTab } from "../../../shared/model";
import { MarkdownEditor } from "../../../shared/ui/markdown-editor";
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
import { ChoiceSection, labelsNamed, type ChoiceField } from "./ChoiceSection";
import { ForgeLogo, LabelBadge, LineCounts, Person } from "./item-parts";
import { BranchOption, PickField } from "./PickField";

const wideFrom = 896;

type Picked = Record<ChoiceField, ReadonlyArray<string>>;

const nothingPicked: Picked = { reviewers: [], assignees: [], labels: [], milestone: [] };

function NoRepository() {
  return (
    <Empty className="m-auto">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <IconPullRequest />
        </EmptyMedia>
        <EmptyTitle>
          <h1>No GitHub or GitLab repository yet</h1>
        </EmptyTitle>
        <EmptyDescription>
          Add a project with one to open a pull request from here.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" render={<Link to="/settings/projects" />}>
          Open projects
        </Button>
      </EmptyContent>
    </Empty>
  );
}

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

  if (load.status === "idle")
    return (
      <p className="text-sm text-muted-foreground">
        {base !== null && base === head
          ? "Choose two different branches."
          : "Choose the branch to merge."}
      </p>
    );

  if (load.status === "loading")
    return (
      <p role="status" className="text-sm">
        <ThinkingShimmer>Comparing the branches…</ThinkingShimmer>
      </p>
    );

  if (load.status === "error")
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <p role="alert" className="text-destructive">
          {load.message}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );

  const { commitCount, files, additions, deletions, unpublished, missionId } = load.comparison;
  const [mission] = missionsOf(missionId ? [missionId] : []);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-sm">
      <p role="status" className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
        {commitCount === 0 ? (
          `Nothing to compare. ${base} already has everything from ${head}.`
        ) : (
          <>
            <span className="text-foreground">
              {`${plural(commitCount, "commit")}, ${plural(files, "file")}`}
            </span>
            <LineCounts additions={additions} deletions={deletions} />
            {unpublished && <span>Creating it publishes this branch.</span>}
          </>
        )}
      </p>
      {mission && (
        <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          {mission.owner && <OwnerIcon owner={mission.owner} className="size-4" />}
          <span className="shrink-0">From the mission</span>
          <Link
            to="/missions/$missionId"
            params={{ missionId: mission.mission.id }}
            className="min-w-0 truncate font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {mission.mission.name}
          </Link>
        </p>
      )}
    </div>
  );
}

function NewPullRequestForm({
  repositories,
  initialRepository,
}: {
  repositories: ReadonlyArray<ProjectForgeRepository>;
  initialRepository: ProjectForgeRepository;
}) {
  const id = useId();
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
  const field = useRef<HTMLTextAreaElement>(null);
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
    <aside
      key="aside"
      aria-label="Details"
      className={`flex min-w-0 flex-col ${wide ? "w-76 shrink-0" : ""}`}
    >
      <ChoiceSection
        field="reviewers"
        names={picked.reviewers}
        target={target}
        choices={{ load, read }}
        onSave={pick("reviewers")}
      >
        {(names) => (
          <ul className="flex flex-col gap-2 text-sm">
            {names.map((name) => (
              <li key={name}>
                <Person name={name} />
              </li>
            ))}
          </ul>
        )}
      </ChoiceSection>
      <ChoiceSection
        field="assignees"
        names={picked.assignees}
        target={target}
        choices={{ load, read }}
        onSave={pick("assignees")}
      >
        {(names) => (
          <ul className="flex flex-col gap-2 text-sm">
            {names.map((name) => (
              <li key={name}>
                <Person name={name} />
              </li>
            ))}
          </ul>
        )}
      </ChoiceSection>
      <ChoiceSection
        field="labels"
        names={picked.labels}
        target={target}
        choices={{ load, read }}
        onSave={pick("labels")}
      >
        {(names) => (
          <ul className="flex flex-wrap gap-1.5">
            {labelsNamed(names, offered?.labels ?? []).map((label) => (
              <li key={label.name} className="max-w-full">
                <LabelBadge label={label} />
              </li>
            ))}
          </ul>
        )}
      </ChoiceSection>
      <ChoiceSection
        field="milestone"
        names={picked.milestone}
        target={target}
        choices={{ load, read }}
        onSave={pick("milestone")}
      >
        {([milestone]) => <p className="text-sm wrap-break-word">{milestone}</p>}
      </ChoiceSection>
    </aside>
  );

  const form = (
    <form
      key="form"
      aria-label={`New ${copy.request}`}
      className="flex min-w-0 flex-1 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void create(false);
      }}
    >
      <div className={`flex min-w-0 gap-3 ${wide ? "items-end" : "flex-col"}`}>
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
          {(branch) => <BranchOption branch={branch} mission={missions.get(branch)} />}
        </PickField>
        {wide && (
          <IconArrowRight
            aria-hidden="true"
            className="mb-2.5 size-4 shrink-0 text-muted-foreground"
          />
        )}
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
      </div>
      {load?.error ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="alert" className="text-destructive">
            {`Couldn’t read ${target.repository}. ${load.error}`}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => read(target)}>
            Retry
          </Button>
        </div>
      ) : (
        <Comparison load={comparison} base={base} head={head} onRetry={compare} />
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>Title</Label>
        <Input
          id={`${id}-title`}
          value={title}
          disabled={busy || written.writing}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={`${id}-description`}>Description</Label>
          <span className="flex items-center gap-1">
            {written.canUndo && !written.writing && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={written.undo}
              >
                <IconUndo aria-hidden="true" data-icon="inline-start" />
                Undo
              </Button>
            )}
            {written.writing ? (
              <>
                <span role="status" className="text-sm">
                  <ThinkingShimmer>Reading the changes…</ThinkingShimmer>
                </span>
                <Button type="button" variant="ghost" size="sm" onClick={written.cancel}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!comparable || busy || compared?.commitCount === 0}
                onClick={() => {
                  if (base !== null && head !== null)
                    void written.write({
                      repository: target,
                      base,
                      head,
                      title: title.slice(0, 1024),
                      body: description,
                    });
                }}
              >
                <IconAi aria-hidden="true" data-icon="inline-start" />
                Write from the changes
              </Button>
            )}
          </span>
        </div>
        <MarkdownEditor
          id={`${id}-description`}
          fieldRef={field}
          value={description}
          disabled={busy || written.writing}
          invalid={false}
          describedBy={undefined}
          onChange={setDescription}
        />
        {written.error && (
          <p role="alert" className="text-sm text-destructive">
            {`Couldn’t write the description. ${written.error}`}
          </p>
        )}
        {offered?.template && description === offered.template && (
          <p className="text-xs text-muted-foreground">
            {`Filled from the repository’s ${copy.request} template.`}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          disabled={busy}
          render={
            <Link
              to="/contributions"
              search={{ kind: "pull-request" }}
              state={() => (pageTab ? { replacesTab: pageTab } : {})}
            />
          }
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!creatable}
          onClick={() => void create(true)}
        >
          {creating === "draft" && <Spinner data-icon="inline-start" aria-hidden />}
          Create as draft
        </Button>
        <Button type="submit" disabled={!creatable}>
          {creating === "ready" && <Spinner data-icon="inline-start" aria-hidden />}
          {`Create ${copy.request}`}
        </Button>
      </div>
    </form>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to contributions"
          render={<Link to="/contributions" search={{ kind: "pull-request" }} />}
        >
          <IconArrowLeft aria-hidden="true" />
        </Button>
        <ForgeLogo provider={target.provider} />
        <span className="truncate text-sm font-medium">{target.repository}</span>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div ref={body} className="relative flex min-w-0 flex-col gap-6 px-6 pt-6 pb-16">
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-xl font-semibold tracking-tight outline-none"
          >
            {`New ${copy.request}`}
          </h1>
          <div className={`flex min-w-0 ${wide ? "items-start gap-8" : "flex-col gap-6"}`}>
            {form}
            {details}
          </div>
        </div>
      </ScrollArea>
    </div>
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
    <NoRepository />
  );
}
