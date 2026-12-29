import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { CheckMark } from "../../contributions/parts";
import { type Colors, themed } from "../../lib/theme";
import { Button, Chip, ChipStrip, IconButton, Segmented } from "../../ui/controls";
import { Banner, Empty } from "../../ui/feedback";
import { SearchField } from "../../ui/field";
import { Icon, type IconName } from "../../ui/icon";
import { SectionHeader } from "../../ui/list";
import { LargeTitle, Screen } from "../../ui/screen";
import { Txt } from "../../ui/text";

type Kind = "pull-request" | "issue";

export function ContributionsView({
  kind,
  requests,
  requestCount,
  issueCount,
  noun,
  query,
  refreshing = false,
  newLabel,
  onNew,
  onKind,
  onQuery,
  onSearch,
  onRefresh,
  filters,
  problems,
  children,
  sheets,
}: {
  readonly kind: Kind;
  readonly requests: string;
  readonly requestCount?: number;
  readonly issueCount?: number;
  readonly noun: string;
  readonly query: string | null;
  readonly refreshing?: boolean;
  readonly newLabel: string;
  readonly onNew?: () => void;
  readonly onKind: (kind: Kind) => void;
  readonly onQuery: (query: string) => void;
  readonly onSearch: () => void;
  readonly onRefresh: () => void;
  readonly filters: ReactNode;
  readonly problems?: ReactNode;
  readonly children?: ReactNode;
  readonly sheets?: ReactNode;
}) {
  return (
    <Screen
      tabs
      onRefresh={onRefresh}
      refreshing={refreshing}
      header={
        <LargeTitle
          title="Contributions"
          actions={
            <>
              <IconButton icon="search" label="Search" onPress={onSearch} />
              {onNew ? <IconButton icon="add" label={newLabel} onPress={onNew} /> : null}
            </>
          }
        />
      }
    >
      {query === null ? null : (
        <SearchField
          autoFocus
          value={query}
          onChangeText={onQuery}
          placeholder={`Search ${noun}`}
        />
      )}
      <Segmented
        value={kind}
        onChange={onKind}
        options={[
          {
            id: "pull-request",
            label: `${requests}${requestCount === undefined ? "" : ` ${requestCount}`}`,
          },
          { id: "issue", label: `Issues${issueCount === undefined ? "" : ` ${issueCount}`}` },
        ]}
      />
      {filters}
      {problems}
      {children}
      {sheets}
    </Screen>
  );
}

export function ContributionFiltersView({
  server,
  involving,
  closed,
  repository,
  labels,
  onServer,
  onInvolving,
  onClosed,
  onRepository,
  onLabels,
}: {
  readonly server?: string;
  readonly involving: boolean;
  readonly closed: boolean;
  readonly repository: string | null;
  readonly labels: number;
  readonly onServer: () => void;
  readonly onInvolving: () => void;
  readonly onClosed: () => void;
  readonly onRepository: () => void;
  readonly onLabels: () => void;
}) {
  return (
    <ChipStrip>
      {server === undefined ? null : <Chip icon="laptop" label={server} onPress={onServer} />}
      <Chip label="Involving you" active={involving} onPress={onInvolving} />
      <Chip label="Closed" active={closed} onPress={onClosed} />
      <Chip
        label={repository ?? "Repository"}
        active={repository !== null}
        onPress={onRepository}
      />
      <Chip label="Labels" active={labels > 0} count={labels || undefined} onPress={onLabels} />
    </ChipStrip>
  );
}

export function ForgeProblemView({
  server,
  hostname,
  reason,
  message,
  onFix,
}: {
  readonly server: string;
  readonly hostname: string;
  readonly reason: "missing-cli" | "sign-in" | "failed";
  readonly message: string;
  readonly onFix: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.banner}>
      <Banner
        tone="warn"
        icon="warning"
        title={
          reason === "sign-in"
            ? `${server} is signed out of ${hostname}`
            : `Couldn’t read ${hostname}`
        }
        detail={message}
        action={
          reason === "failed" ? undefined : (
            <Button label="Fix" size="sm" tone="secondary" onPress={onFix} />
          )
        }
      />
    </View>
  );
}

export function NoContributionsView({
  kind,
  noun,
  narrowed,
  repositories,
  state,
  onClear,
}: {
  readonly kind: Kind;
  readonly noun: string;
  readonly narrowed: boolean;
  readonly repositories: number;
  readonly state: "open" | "closed";
  readonly onClear: () => void;
}) {
  return (
    <Empty
      icon={kind === "issue" ? "issue" : "pull-request"}
      title={
        narrowed
          ? `No ${noun} match`
          : repositories === 0
            ? "No GitHub or GitLab repository yet"
            : `No ${state} ${noun}`
      }
      detail={
        narrowed || repositories > 0
          ? undefined
          : "Add a project with one and its work shows up here."
      }
      action={
        narrowed ? (
          <Button label="Clear filters" tone="secondary" size="sm" onPress={onClear} />
        ) : undefined
      }
    />
  );
}

export function ContributionGroupView({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <View>
      <SectionHeader title={title} count={count} />
      {children}
    </View>
  );
}

export function ContributionRowView({
  icon,
  tone,
  state,
  title,
  repository,
  reference,
  author,
  notes,
  conflicting = false,
  updated,
  checks,
  onPress,
}: {
  readonly icon: IconName;
  readonly tone: keyof Colors;
  readonly state: string;
  readonly title: string;
  readonly repository: string;
  readonly reference: string;
  readonly author?: string | null;
  readonly notes?: string;
  readonly conflicting?: boolean;
  readonly updated: string;
  readonly checks?: ComponentProps<typeof CheckMark>["state"] | null;
  readonly onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${state}. ${title}. ${repository} ${reference}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.mark}>
        <Icon icon={icon} size={19} tone={tone} />
      </View>
      <View style={styles.text}>
        <Txt variant="item" numberOfLines={2}>
          {title}
        </Txt>
        <Txt variant="caption" tone="mutedForeground" numberOfLines={1}>
          {[`${repository.split("/").at(-1)} ${reference}`, author].filter(Boolean).join(" · ")}
        </Txt>
        {notes ? (
          <Txt variant="caption" tone={conflicting ? "removed" : "mutedForeground"}>
            {notes}
          </Txt>
        ) : null}
      </View>
      <View style={styles.side}>
        <Txt variant="caption" tone="mutedForeground">
          {updated}
        </Txt>
        {checks ? <CheckMark state={checks} size={16} /> : null}
      </View>
    </Pressable>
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
