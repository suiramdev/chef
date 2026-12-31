import { plural } from "@chef/client-runtime/plural";
import { coffeeComparison } from "@chef/client-runtime/spending-facts";
import type { GenerationKind } from "@chef/domain";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { type Colors, themed, useColors } from "../lib/theme";
import { Segmented } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { Group, Row, SectionHeader } from "../ui/list";
import { Txt } from "../ui/text";

const counts = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const sinceDay = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
});

const kinds: Record<
  GenerationKind,
  { label: string; swatch: keyof Colors; one: string; many: string }
> = {
  reply: { label: "Mission replies", swatch: "chart3", one: "reply", many: "replies" },
  title: { label: "Titles and branch names", swatch: "chart1", one: "mission", many: "missions" },
  delegation: { label: "Sub-agents", swatch: "chart5", one: "started", many: "started" },
  rephrase: { label: "Rephrasing", swatch: "chart2", one: "prompt", many: "prompts" },
  draft: { label: "Draft assistant", swatch: "chart4", one: "draft", many: "drafts" },
  "commit-message": {
    label: "Commit messages",
    swatch: "chart1",
    one: "message",
    many: "messages",
  },
  "cook-assistant": { label: "Cook assistant", swatch: "chart5", one: "answer", many: "answers" },
  "prompt-suggestion": {
    label: "Prompt suggestions",
    swatch: "chart2",
    one: "suggestion",
    many: "suggestions",
  },
  "ai-review": { label: "AI reviews", swatch: "chart4", one: "review", many: "reviews" },
  "reading-guide": { label: "Reading guides", swatch: "chart3", one: "guide", many: "guides" },
};

const money = (amount: number) => (amount > 0 && amount < 0.01 ? "<$0.01" : dollars.format(amount));

const share = (ratio: number) =>
  ratio > 0 && ratio < 0.01 ? "<1%" : `${Math.round(ratio * 100)}%`;

export function AnalyticsView({
  part,
  onPart,
  children,
}: {
  readonly part: "spending" | "activity";
  readonly onPart: (part: "spending" | "activity") => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      <Segmented
        value={part}
        onChange={onPart}
        options={[
          { id: "spending", label: "Spending" },
          { id: "activity", label: "Activity" },
        ]}
      />
      {children}
    </>
  );
}

export function ActivityPartView({ children }: { readonly children: ReactNode }) {
  const styles = useStyles();

  return <View style={styles.gap}>{children}</View>;
}

export function NothingSpentView() {
  return (
    <Empty
      icon="pie-chart"
      title="Nothing spent yet"
      detail="Start a mission and its replies, titles and rephrases show up here."
    />
  );
}

export function SpendingView({
  cost,
  missions,
  since,
  bar,
  children,
  averageMission,
  favoriteModel,
  favoriteModelShare,
  cacheShare,
  outputTokens,
  pages,
  priciest,
}: {
  readonly cost: number;
  readonly missions: number;
  readonly since: string | null;
  readonly bar: ReactNode;
  readonly children: ReactNode;
  readonly averageMission: number | null;
  readonly favoriteModel?: string;
  readonly favoriteModelShare?: number;
  readonly cacheShare: number | null;
  readonly outputTokens: number;
  readonly pages: number;
  readonly priciest?: ReactNode;
}) {
  const styles = useStyles();

  return (
    <>
      <View style={styles.total}>
        <Txt variant="display" style={styles.amount}>
          {money(cost)}
        </Txt>
        <Txt variant="small" tone="mutedForeground" style={styles.center}>
          {`Across ${plural(missions, "mission")}${
            since ? ` since ${sinceDay.format(new Date(since))}` : ""
          }. ${coffeeComparison(cost)}.`}
        </Txt>
      </View>
      {cost > 0 ? <View style={styles.bar}>{bar}</View> : null}
      <SectionHeader title="Where it went" />
      <Group>{children}</Group>
      <SectionHeader title="Nice to know" />
      <Group>
        <Row
          title="A typical mission"
          value={averageMission === null ? "None yet" : money(averageMission)}
        />
        <Row
          title="Favorite model"
          detail={
            favoriteModelShare === undefined
              ? undefined
              : `${share(favoriteModelShare)} of your spend`
          }
          value={favoriteModel ?? "None yet"}
        />
        <Row
          title="Read from cache"
          detail="Of input tokens, the cheap kind"
          value={cacheShare === null ? "None yet" : share(cacheShare)}
        />
        <Row
          title="Written for you"
          detail={`${counts.format(outputTokens)} output tokens`}
          value={plural(pages, "page")}
        />
        {priciest}
      </Group>
    </>
  );
}

export function SpendingBarPart({
  kind,
  ratio,
}: {
  readonly kind: GenerationKind;
  readonly ratio: number;
}) {
  const colors = useColors();

  return (
    <View style={{ flexGrow: ratio, minWidth: 3, backgroundColor: colors[kinds[kind].swatch] }} />
  );
}

export function SpendingRowView({
  kind,
  count,
  cost,
}: {
  readonly kind: GenerationKind;
  readonly count: number;
  readonly cost: number;
}) {
  const styles = useStyles();
  const colors = useColors();
  const { label, swatch, one, many } = kinds[kind];

  return (
    <Row
      media={<View style={[styles.swatch, { backgroundColor: colors[swatch] }]} />}
      title={label}
      detail={count === 0 ? "None yet" : `${counts.format(count)} ${count === 1 ? one : many}`}
      value={money(cost)}
    />
  );
}

export function PriciestMissionView({
  name,
  cost,
  onPress,
}: {
  readonly name: string;
  readonly cost: number;
  readonly onPress: () => void;
}) {
  return (
    <Row
      title="Priciest mission"
      detail={name}
      value={money(cost)}
      trail="forward"
      onPress={onPress}
    />
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    gap: { paddingTop: 10 },
    total: { alignItems: "center", gap: 4, paddingHorizontal: 24, paddingVertical: 22 },
    amount: { fontSize: 44, lineHeight: 52 },
    center: { textAlign: "center" },
    bar: {
      flexDirection: "row",
      height: 12,
      gap: 2,
      marginHorizontal: 16,
      borderRadius: 6,
      overflow: "hidden",
    },
    swatch: { width: 12, height: 12, borderRadius: 4 },
  }),
);
