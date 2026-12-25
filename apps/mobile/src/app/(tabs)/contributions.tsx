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
import { Pressable, StyleSheet, View } from "react-native";

import { forgeRepositories, openItem } from "../../contributions/forge";
import { CheckMark, itemLook } from "../../contributions/parts";
import { themed } from "../../lib/theme";
import { useNow } from "../../model/clock";
import { setPreferences } from "../../model/preferences";
import { useRemote } from "../../model/remote";
import {
  allows,
  environmentParam,
  useEnvironments,
  useSettingsServer,
} from "../../model/use-environments";
import { Button, Chip, ChipStrip, IconButton, Segmented } from "../../ui/controls";
import { Banner, Empty, Loading, Problem } from "../../ui/feedback";
import { SearchField } from "../../ui/field";
import { Icon } from "../../ui/icon";
import { SectionHeader } from "../../ui/list";
import { MultiPickSheet, PickSheet } from "../../ui/pick-sheet";
import { LargeTitle, Screen } from "../../ui/screen";
import { Txt } from "../../ui/text";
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
  const styles = useStyles();
  const look = itemLook(item);
  const review = item.review ? reviews[item.review] : undefined;
  const notes = [
    item.conflicting ? "Conflicts" : null,
    review,
    item.comments > 0 ? plural(item.comments, "comment") : null,
  ].filter(Boolean);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${look.label}. ${item.title}. ${item.repository} ${forgeItemReference(item)}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.mark}>
        <Icon icon={look.icon} size={19} tone={look.tone} />
      </View>
      <View style={styles.text}>
        <Txt variant="item" numberOfLines={2}>
          {item.title}
        </Txt>
        <Txt variant="caption" tone="mutedForeground" numberOfLines={1}>
          {[`${item.repository.split("/").at(-1)} ${forgeItemReference(item)}`, item.author]
            .filter(Boolean)
            .join(" · ")}
        </Txt>
        {notes.length > 0 ? (
          <Txt variant="caption" tone={item.conflicting ? "removed" : "mutedForeground"}>
            {notes.join(" · ")}
          </Txt>
        ) : null}
      </View>
      <View style={styles.side}>
        <Txt variant="caption" tone="mutedForeground">
          {formatCompactRelativeTime(item.updatedAt, now)}
        </Txt>
        {item.checks ? <CheckMark state={item.checks} size={16} /> : null}
      </View>
    </Pressable>
  );
}

export default function ContributionsScreen() {
  const styles = useStyles();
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
    <Screen
      tabs
      onRefresh={() => void remote.refresh()}
      refreshing={remote.loading && loaded !== undefined}
      header={
        <LargeTitle
          title="Contributions"
          actions={
            <>
              <IconButton
                icon="search"
                label="Search"
                onPress={() => setQuery(query === null ? "" : null)}
              />
              {repositories.length > 0 && allows(environment, "git") ? (
                <IconButton
                  icon="add"
                  label={`New ${copy.request}`}
                  onPress={() =>
                    router.push({
                      pathname: "/env/[environmentId]/item/new",
                      params: { environmentId: environmentParam(environment) },
                    })
                  }
                />
              ) : null}
            </>
          }
        />
      }
    >
      {query === null ? null : (
        <SearchField
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${noun}`}
        />
      )}
      <Segmented
        value={kind}
        onChange={setKind}
        options={[
          {
            id: "pull-request",
            label: `${copy.Requests}${loaded ? ` ${count("pull-request")}` : ""}`,
          },
          { id: "issue", label: `Issues${loaded ? ` ${count("issue")}` : ""}` },
        ]}
      />
      <ChipStrip>
        {all.length > 1 ? (
          <Chip icon="laptop" label={environment.label} onPress={() => setSheet("server")} />
        ) : null}
        <Chip
          label="Involving you"
          active={scope.involving}
          onPress={() => setScope({ ...scope, involving: !scope.involving })}
        />
        <Chip
          label="Closed"
          active={scope.state === "closed"}
          onPress={() => setScope({ ...scope, state: scope.state === "open" ? "closed" : "open" })}
        />
        <Chip
          label={
            filters.repository
              ? (listed.get(filters.repository)?.split("/").at(-1) ?? "Repository")
              : "Repository"
          }
          active={filters.repository !== null}
          onPress={() => setSheet("repository")}
        />
        <Chip
          label="Labels"
          active={filters.labels.size > 0}
          count={filters.labels.size || undefined}
          onPress={() => setSheet("labels")}
        />
      </ChipStrip>
      {loaded?.problems.map((problem) => (
        <View key={problem.hostname} style={styles.banner}>
          <Banner
            tone="warn"
            icon="warning"
            title={
              problem.reason === "sign-in"
                ? `${environment.label} is signed out of ${problem.hostname}`
                : `Couldn’t read ${problem.hostname}`
            }
            detail={problem.message}
            action={
              problem.reason === "failed" ? undefined : (
                <Button
                  label="Fix"
                  size="sm"
                  tone="secondary"
                  onPress={() => router.push("/settings/source-control")}
                />
              )
            }
          />
        </View>
      ))}
      {!loaded && remote.error ? (
        <Problem message={remote.error} onRetry={() => void remote.refresh()} />
      ) : !loaded ? (
        <Loading label={environment.state === "connected" ? `Loading ${noun}` : "Connecting"} />
      ) : shown.length === 0 ? (
        <Empty
          icon={kind === "issue" ? "issue" : "pull-request"}
          title={
            narrowed
              ? `No ${noun} match`
              : loaded.repositories === 0
                ? "No GitHub or GitLab repository yet"
                : `No ${scope.state} ${noun}`
          }
          detail={
            narrowed || loaded.repositories > 0
              ? undefined
              : "Add a project with one and its work shows up here."
          }
          action={
            narrowed ? (
              <Button
                label="Clear filters"
                tone="secondary"
                size="sm"
                onPress={() => {
                  setFilters(noFilters);
                  setQuery(null);
                }}
              />
            ) : undefined
          }
        />
      ) : (
        groups.map((group) =>
          group.items.length === 0 ? null : (
            <View key={group.relation}>
              <SectionHeader title={group.title} count={group.items.length} />
              {group.items.map((item) => (
                <ItemRow
                  key={forgeItemId(item)}
                  item={item}
                  now={now}
                  onPress={() => openItem(environment, item)}
                />
              ))}
            </View>
          ),
        )
      )}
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
    </Screen>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    banner: { paddingHorizontal: 16, paddingBottom: 8 },
    row: { flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
    pressed: { backgroundColor: colors.hover },
    mark: { height: 21, justifyContent: "center" },
    text: { flex: 1, minWidth: 0, gap: 2 },
    side: { alignItems: "flex-end", gap: 6 },
  }),
);
