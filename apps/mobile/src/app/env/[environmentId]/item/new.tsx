import { forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { plural } from "@chef/client-runtime/plural";
import { pullRequestDescriptionLimit } from "@chef/protocol";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { ChoiceRows, type Choices } from "../../../../contributions/details";
import { forgeRepositories, missionBranches } from "../../../../contributions/forge";
import type { EnvironmentView } from "../../../../model/environments";
import { forget, useRemote, useSend } from "../../../../model/remote";
import { allows, useEnvironment } from "../../../../model/use-environments";
import {
  ComparisonView,
  NewPullRequestView,
  NoPullRequestView,
  RepositoryProblemView,
} from "../../../../screens/env/environmentId/item/new-view";
import { Note } from "../../../../ui/list";
import { PickSheet } from "../../../../ui/pick-sheet";
import { toast } from "../../../../ui/toast";

const nothingPicked: Choices = { reviewers: [], assignees: [], labels: [], milestone: [] };

function Form({ environment }: { readonly environment: EnvironmentView }) {
  const repositories = forgeRepositories(environment);
  const recent = (environment.snapshot?.missions ?? [])
    .toSorted((left, right) => right.lastActivityAt.localeCompare(left.lastActivityAt))
    .flatMap((mission) => mission.workspaces)
    .flatMap(({ repositoryId }) =>
      repositories.filter((entry) => entry.repositoryIds.includes(repositoryId)),
    );

  const [key, setKey] = useState((recent[0] ?? repositories[0])?.key ?? "");
  const [chosenBase, setBase] = useState<string | null>(null);
  const [chosenHead, setHead] = useState<string | null>(null);
  const [typedTitle, setTitle] = useState<string | null>(null);
  const [typedBody, setBody] = useState<string | null>(null);
  const [draft, setDraft] = useState(false);
  const [picked, setPicked] = useState<Choices>(nothingPicked);
  const [sheet, setSheet] = useState<"repository" | "base" | "head" | null>(null);
  const { busy, pending, send } = useSend(environment.key);
  const repository = repositories.find((entry) => entry.key === key);
  const target = repository?.target;
  const choices = useRemote(
    environment.key,
    target ? { type: "forge-repository-choices", repository: target } : null,
    "forge-repository-choices",
    { timeoutMs: 45_000 },
  );

  const offered = choices.value?.choices;
  const missions = repository
    ? missionBranches(environment.snapshot?.missions ?? [], repository)
    : new Map<string, never>();

  const base = chosenBase ?? offered?.defaultBranch ?? null;
  const head =
    chosenHead ??
    (base === null ? null : ([...missions.keys()].find((branch) => branch !== base) ?? null));

  const comparable = target && base !== null && head !== null && base !== head;
  const comparison = useRemote(
    environment.key,
    comparable ? { type: "compare-forge-branches", repository: target, base, head } : null,
    "forge-comparison",
    { timeoutMs: 45_000 },
  );

  if (!repository || !target) return <NoPullRequestView reason="no-repository" />;

  const copy = forgeCopy(target.provider);
  const compared = comparison.value?.comparison;
  const title =
    typedTitle ??
    (compared?.commitCount === 1 ? compared.commits[0]?.title : undefined) ??
    (head === null ? undefined : missions.get(head)?.name) ??
    "";

  const body = typedBody ?? offered?.template ?? "";
  const branches = [...new Set([...missions.keys(), ...(offered?.branches ?? [])])];

  const write = async () => {
    if (!comparable) return;
    const written = await send(
      {
        type: "write-pull-request",
        requestId: globalThis.crypto.randomUUID(),
        repository: target,
        base,
        head,
        title: title.slice(0, 1024),
        body,
      },
      "pull-request-text",
      { tag: "write", timeoutMs: 180_000 },
    );

    if (!written) return;
    setTitle(written.title);
    setBody(written.body);
  };

  const create = async () => {
    if (!comparable) return;
    const opened = await send(
      {
        type: "open-pull-request",
        repository: target,
        base,
        head,
        title: title.trim(),
        body,
        draft,
        reviewers: picked.reviewers,
        assignees: picked.assignees,
        labels: picked.labels,
        milestone: picked.milestone[0] ?? null,
      },
      "pull-request-opened",
      { tag: "create", timeoutMs: 90_000 },
    );

    if (!opened) return;
    forget(`${environment.key} {"type":"forge-items"`);

    for (const problem of opened.problems) toast(problem, { icon: "warning" });

    router.replace({
      pathname: "/env/[environmentId]/item/[itemId]",
      params: {
        environmentId: environment.environmentId ?? environment.key,
        itemId: forgeItemId(opened.item),
      },
    });
  };

  const problem = choices.error ?? comparison.error;

  return (
    <NewPullRequestView
      noun={copy.request}
      server={environment.label}
      repository={target.repository}
      from={head ?? "Choose a branch"}
      into={base ?? (choices.loading ? "Loading…" : "Choose a branch")}
      title={title}
      body={body}
      bodyLimit={pullRequestDescriptionLimit}
      draft={draft}
      writing={pending === "write"}
      creating={pending === "create"}
      disabled={
        !comparable ||
        busy ||
        title.trim() === "" ||
        compared?.commitCount === 0 ||
        body.length > pullRequestDescriptionLimit
      }
      writeDisabled={!comparable || busy || compared?.commitCount === 0}
      onRepository={() => setSheet("repository")}
      onFrom={() => setSheet("head")}
      onInto={() => setSheet("base")}
      onTitle={setTitle}
      onBody={setBody}
      onDraft={setDraft}
      onWrite={allows(environment, "operate") ? () => void write() : undefined}
      onCreate={() => void create()}
      comparison={
        problem ? (
          <RepositoryProblemView
            error={problem}
            onRetry={() => void (choices.error ? choices : comparison).refresh()}
          />
        ) : compared ? (
          compared.commitCount === 0 ? (
            <Note>{`${base} already has everything from ${head}.`}</Note>
          ) : (
            <ComparisonView
              commits={plural(compared.commitCount, "commit")}
              files={plural(compared.files, "file")}
              additions={compared.additions}
              deletions={compared.deletions}
              unpublished={compared.unpublished}
            />
          )
        ) : comparable ? (
          <Note>Comparing the branches…</Note>
        ) : base !== null && base === head ? (
          <Note>Choose two different branches.</Note>
        ) : null
      }
      sheets={
        <>
          <PickSheet
            open={sheet === "repository"}
            title="Repository"
            search="Search repositories"
            value={key}
            options={repositories.map((entry) => ({
              value: entry.key,
              label: entry.target.repository,
            }))}
            onClose={() => setSheet(null)}
            onPick={(next) => {
              setSheet(null);

              if (next === key) return;
              setKey(next);
              setBase(null);
              setHead(null);
              setPicked(nothingPicked);
            }}
          />
          <PickSheet
            open={sheet === "head" || sheet === "base"}
            title={sheet === "head" ? "Merge from" : "Merge into"}
            search="Search branches"
            value={(sheet === "head" ? head : base) ?? undefined}
            options={branches.map((branch) => ({
              value: branch,
              label: branch,
              detail: missions.get(branch)?.name,
            }))}
            onClose={() => setSheet(null)}
            onPick={(branch) => {
              if (sheet === "head") setHead(branch);
              else setBase(branch);

              setSheet(null);
            }}
          />
        </>
      }
    >
      <ChoiceRows
        environment={environment}
        target={target}
        editable
        fields={["reviewers", "assignees", "labels", "milestone"]}
        values={picked}
        onChange={(field, names) => setPicked((current) => ({ ...current, [field]: names }))}
      />
    </NewPullRequestView>
  );
}

export default function NewPullRequestScreen() {
  const params = useLocalSearchParams<{ environmentId: string }>();
  const environment = useEnvironment(params.environmentId);

  return environment?.snapshot ? (
    <Form environment={environment} />
  ) : (
    <NoPullRequestView reason="not-connected" />
  );
}
