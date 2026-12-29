import { forgeCopy, forgeKindOf } from "@chef/client-runtime/forge-copy";
import { groupItems, matches, noFilters, passes } from "@chef/client-runtime/forge-item-groups";
import { forgeRepositoryKey } from "@chef/client-runtime/forge-repository";
import type { ForgeItemKind, ForgeItemScope } from "@chef/domain";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useForgeRepositories } from "../model/forge-repositories";
import { useForgeItems } from "../model/use-forge-items";
import {
  ContributionsPageView,
  ItemTabsPanelView,
  LoadingItemsView,
  NewRequestView,
  NoItemsView,
  NoMatchView,
  NoRepositoriesView,
  ProblemView,
} from "./ContributionsPageView";
import { ago } from "./item-parts";
import { ItemFilters } from "./ItemFilters";
import { ItemList } from "./ItemList";

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export function ContributionsPage({ kind }: { kind: ForgeItemKind }) {
  const navigate = useNavigate();
  const now = useMinuteClock();
  const repositories = useForgeRepositories();
  const [scope, setScope] = useState<ForgeItemScope>({ involving: true, state: "open" });
  const [filters, setFilters] = useState(noFilters);
  const [query, setQuery] = useState("");
  const { load, refresh } = useForgeItems(scope);
  const filter = useRef<HTMLInputElement>(null);
  const page = useRef<HTMLElement>(null);
  const introduced = useRef(false);
  const { forgeItems } = load;
  const items = forgeItems?.items ?? [];
  const filtered = items.filter((item) => passes(item, filters));
  const ofKind = filtered.filter((item) => item.kind === kind);
  const search = query.trim();
  const visible = search ? ofKind.filter((item) => matches(item, search)) : ofKind;
  const narrowed = search !== "" || filters.repository !== null || filters.labels.size > 0;
  const forge = forgeKindOf([
    ...items.map((item) => item.provider),
    ...repositories.map(({ target }) => target.provider),
  ]);

  const copy = forgeCopy(forge);
  const noun = kind === "issue" ? "issues" : copy.requests;
  const chosen = repositories.find(({ key }) => key === filters.repository);
  const listed = [
    ...new Map(
      [...repositories.map(({ target }) => target), ...items].map((item) => [
        forgeRepositoryKey(item),
        item,
      ]),
    ).values(),
  ];

  useEffect(() => {
    function focusFilter(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      filter.current?.focus();
    }

    window.addEventListener("keydown", focusFilter);

    return () => window.removeEventListener("keydown", focusFilter);
  }, []);

  const counted = forgeItems && (forgeItems.problems.length === 0 || items.length > 0);
  const countOf = (value: ForgeItemKind) =>
    counted ? filtered.filter((item) => item.kind === value).length : undefined;

  const newRequest = (size: "default" | "sm") => (
    <NewRequestView size={size} request={copy.request} repositoryId={chosen?.repositoryIds[0]} />
  );

  function clearFilters() {
    setQuery("");
    setFilters(noFilters);
    filter.current?.focus();
  }

  return (
    <ContributionsPageView
      ref={page}
      loading={load.loading}
      updated={
        load.loadedAt === undefined ? undefined : ago(new Date(load.loadedAt).toISOString(), now)
      }
      newRequest={repositories.length > 0 && newRequest("default")}
      error={
        load.error &&
        (forgeItems
          ? "Couldn’t refresh. Showing the last results."
          : `Couldn’t load your contributions. ${load.error}`)
      }
      onRefresh={refresh}
      problems={forgeItems?.problems.map((problem) => (
        <ProblemView
          key={problem.hostname}
          hostname={problem.hostname}
          reason={problem.reason}
          message={problem.message}
        />
      ))}
    >
      {forgeItems?.repositories === 0 ? (
        <NoRepositoriesView />
      ) : (
        <ItemTabsPanelView
          filterRef={filter}
          kind={kind}
          requestsLabel={copy.Requests}
          requests={countOf("pull-request")}
          issues={countOf("issue")}
          query={query}
          onKindChange={(value) =>
            void navigate({ to: "/contributions", search: { kind: value }, replace: true })
          }
          onQueryChange={setQuery}
          onEnterList={() =>
            page.current?.querySelector<HTMLElement>("[data-item-row][tabindex='0']")?.focus()
          }
          filters={
            <ItemFilters
              items={items.filter((item) => item.kind === kind)}
              repositories={listed}
              scope={scope}
              filters={filters}
              onScopeChange={setScope}
              onFiltersChange={setFilters}
            />
          }
        >
          {!forgeItems ? (
            load.loading && <LoadingItemsView />
          ) : visible.length > 0 ? (
            <ItemList
              key={`${scope.involving}:${scope.state}`}
              groups={scope.involving ? groupItems(visible, kind) : undefined}
              flat={scope.involving ? undefined : visible}
              label={kind === "issue" ? "Issues" : copy.Requests}
              now={now}
              introduced={introduced}
            />
          ) : narrowed && items.some((item) => item.kind === kind) ? (
            <NoMatchView
              search={search}
              noun={noun}
              onlySearch={search !== "" && filters === noFilters}
              onClear={clearFilters}
            />
          ) : (
            forgeItems.problems.length === 0 && (
              <NoItemsView
                kind={kind}
                noun={noun}
                state={scope.state}
                involving={scope.involving}
                newRequest={kind === "pull-request" && repositories.length > 0 && newRequest("sm")}
                onShowAll={() => setScope({ ...scope, involving: false })}
              />
            )
          )}
        </ItemTabsPanelView>
      )}
    </ContributionsPageView>
  );
}
