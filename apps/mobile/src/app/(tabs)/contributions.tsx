import { forgeCopy, forgeKindOf } from "@chef/client-runtime/forge-copy";
import {
  groupItems,
  type ItemFilters,
  matches,
  noFilters,
  passes,
} from "@chef/client-runtime/forge-item-groups";
import { forgeItemId, forgeItemReference } from "@chef/client-runtime/forge-item-id";
import { forgeRepositoryKey } from "@chef/client-runtime/forge-repository";
import { plural } from "@chef/client-runtime/plural";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import type { ForgeItem, ForgeItemKind, ForgeItemScope } from "@chef/domain";
import { router } from "expo-router";
import { useState } from "react";

import { forgeRepositories, openItem } from "../../contributions/forge";
import { itemLook } from "../../contributions/parts";
import { useNow } from "../../model/clock";
import { setPreferences } from "../../model/preferences";
import { useRemote } from "../../model/remote";
import {
  allows,
  environmentParam,
  useEnvironments,
  useSettingsServer,
} from "../../model/use-environments";
import {
  ContributionFiltersView,
  ContributionGroupView,
  ContributionRowView,
  ContributionsView,
  ForgeProblemView,
  NoContributionsView,
} from "../../screens/tabs/contributions-view";
import { Loading, Problem } from "../../ui/feedback";
import { MultiPickSheet, PickSheet } from "../../ui/pick-sheet";
import { Welcome } from "../../ui/welcome";

const reviews: Partial<Record<NonNullable<ForgeItem["review"]>, string>> = {
  approved: "Approved",
  "changes-requested": "Changes requested",
};

function ItemRow({
  item,
  now,
  onPress,
}: {
  readonly item: ForgeItem;
  readonly now: number;
  readonly onPress: () => void;
}) {
  const look = itemLook(item);
  const review = item.review ? reviews[item.review] : undefined;
  const notes = [
    item.conflicting ? "Conflicts" : null,
    review,
    item.comments > 0 ? plural(item.comments, "comment") : null,
  ].filter(Boolean);

  return (
    <ContributionRowView
      icon={look.icon}
      tone={look.tone}
      state={look.label}
      title={item.title}
      repository={item.repository}
      reference={forgeItemReference(item)}
      author={item.author}
      notes={notes.join(" · ")}
      conflicting={item.conflicting}
      updated={formatCompactRelativeTime(item.updatedAt, now)}
      checks={item.checks}
      onPress={onPress}
    />
  );
}

export default function ContributionsScreen() {
  const all = useEnvironments();
  const environment = useSettingsServer();
  const now = useNow();
  const [kind, setKind] = useState<ForgeItemKind>("pull-request");
  const [scope, setScope] = useState<ForgeItemScope>({ involving: true, state: "open" });
  const [filters, setFilters] = useState<ItemFilters>(noFilters);
  const [query, setQuery] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"server" | "repository" | "labels" | null>(null);
  const remote = useRemote(environment?.key, { type: "forge-items", scope }, "forge-items", {
    timeoutMs: 60_000,
  });

  if (!environment) return <Welcome />;
  const loaded = remote.value?.forgeItems;
  const items = loaded?.items ?? [];
  const repositories = forgeRepositories(environment);
  const copy = forgeCopy(
    forgeKindOf([
      ...items.map((item) => item.provider),
      ...repositories.map(({ target }) => target.provider),
    ]),
  );

  const filtered = items.filter((item) => passes(item, filters));
  const search = query?.trim() ?? "";
  const shown = filtered.filter(
    (item) => item.kind === kind && (search === "" || matches(item, search)),
  );

  const groups = scope.involving
    ? groupItems(shown, kind)
    : [{ relation: "all", title: scope.state === "open" ? "Open" : "Closed", items: shown }];

  const listed = new Map<string, string>([
    ...repositories.map(({ key, target }): [string, string] => [key, target.repository]),
    ...items.map((item): [string, string] => [forgeRepositoryKey(item), item.repository]),
  ]);

  const labels = [
    ...new Map(items.flatMap((item) => item.labels).map((label) => [label.name, label])).values(),
  ];

  const narrowed = search !== "" || filters.repository !== null || filters.labels.size > 0;
  const noun = kind === "issue" ? "issues" : copy.requests;
  const count = (wanted: ForgeItemKind) => filtered.filter((item) => item.kind === wanted).length;

  return (
    <ContributionsView
      kind={kind}
      requests={copy.Requests}
      requestCount={loaded ? count("pull-request") : undefined}
      issueCount={loaded ? count("issue") : undefined}
      noun={noun}
      query={query}
      refreshing={remote.loading && loaded !== undefined}
      newLabel={`New ${copy.request}`}
      onNew={
        repositories.length > 0 && allows(environment, "git")
          ? () =>
              router.push({
                pathname: "/env/[environmentId]/item/new",
                params: { environmentId: environmentParam(environment) },
              })
          : undefined
      }
      onKind={setKind}
      onQuery={setQuery}
      onSearch={() => setQuery(query === null ? "" : null)}
      onRefresh={() => void remote.refresh()}
      filters={
        <ContributionFiltersView
          server={all.length > 1 ? environment.label : undefined}
          involving={scope.involving}
          closed={scope.state === "closed"}
          repository={
            filters.repository
              ? (listed.get(filters.repository)?.split("/").at(-1) ?? "Repository")
              : null
          }
          labels={filters.labels.size}
          onServer={() => setSheet("server")}
          onInvolving={() => setScope({ ...scope, involving: !scope.involving })}
          onClosed={() => setScope({ ...scope, state: scope.state === "open" ? "closed" : "open" })}
          onRepository={() => setSheet("repository")}
          onLabels={() => setSheet("labels")}
        />
      }
      problems={loaded?.problems.map((problem) => (
        <ForgeProblemView
          key={problem.hostname}
          server={environment.label}
          hostname={problem.hostname}
          reason={problem.reason}
          message={problem.message}
          onFix={() => router.push("/settings/source-control")}
        />
      ))}
      sheets={
        <>
          <PickSheet
            open={sheet === "server"}
            title="Server"
            value={environment.key}
            options={all.map((entry) => ({ value: entry.key, label: entry.label }))}
            onClose={() => setSheet(null)}
            onPick={(settingsServer) => {
              setSheet(null);
              setFilters(noFilters);
              setPreferences({ settingsServer });
            }}
          />
          <PickSheet<string | null>
            open={sheet === "repository"}
            title="Repository"
            search="Search repositories"
            value={filters.repository}
            options={[
              { value: null, label: "Every repository" },
              ...[...listed].map(([value, label]) => ({ value, label })),
            ]}
            onClose={() => setSheet(null)}
            onPick={(repository) => {
              setSheet(null);
              setFilters({ ...filters, repository });
            }}
          />
          <MultiPickSheet
            open={sheet === "labels"}
            title="Labels"
            search="Search labels"
            empty="Nothing here has a label."
            options={labels.map(({ name }) => ({ value: name, label: name }))}
            values={[...filters.labels]}
            onClose={(names) => {
              setSheet(null);
              setFilters({ ...filters, labels: new Set(names) });
            }}
          />
        </>
      }
    >
      {!loaded && remote.error ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : !loaded ? (
        <Loading label={environment.state === "connected" ? `Loading ${noun}` : "Connecting"} />
      ) : shown.length === 0 ? (
        <NoContributionsView
          kind={kind}
          noun={noun}
          narrowed={narrowed}
          repositories={loaded.repositories}
          state={scope.state}
          onClear={() => {
            setFilters(noFilters);
            setQuery(null);
          }}
        />
      ) : (
        groups.map((group) =>
          group.items.length === 0 ? null : (
            <ContributionGroupView
              key={group.relation}
              title={group.title}
              count={group.items.length}
            >
              {group.items.map((item) => (
                <ItemRow
                  key={forgeItemId(item)}
                  item={item}
                  now={now}
                  onPress={() => openItem(environment, item)}
                />
              ))}
            </ContributionGroupView>
          ),
        )
      )}
    </ContributionsView>
  );
}
