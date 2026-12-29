import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { StateBadge } from "../../../../contributions/parts";
import type { Colors } from "../../../../lib/theme";
import { Button, IconButton } from "../../../../ui/controls";
import { LineCount } from "../../../../ui/diff-lines-view";
import { Empty, Loading, Problem } from "../../../../ui/feedback";
import { Field } from "../../../../ui/field";
import type { IconName } from "../../../../ui/icon";
import { Group, PlainRows, Row } from "../../../../ui/list";
import { NavBar, Screen } from "../../../../ui/screen";
import { Sheet } from "../../../../ui/sheet";
import { Txt } from "../../../../ui/text";

export function MissingItemView() {
  return (
    <Screen header={<NavBar title="Contribution" />}>
      <Empty icon="pull-request" title="Contribution not found" />
    </Screen>
  );
}

export function LoadingItemView({
  reference,
  repository,
  error,
  onRetry,
}: {
  readonly reference: string;
  readonly repository: string;
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  return (
    <Screen header={<NavBar title={reference} subtitle={repository} />}>
      {error ? (
        <Problem message={error} onRetry={onRetry} />
      ) : (
        <Loading label={`Loading ${reference}`} />
      )}
    </Screen>
  );
}

export function ItemHeadView({
  title,
  icon,
  tone,
  state,
  author,
  updated,
  additions,
  deletions,
  branches,
}: {
  readonly title: string;
  readonly icon: IconName;
  readonly tone: keyof Colors;
  readonly state: string;
  readonly author: string | null;
  readonly updated: string;
  readonly additions?: number;
  readonly deletions?: number;
  readonly branches?: string;
}) {
  return (
    <View style={styles.head}>
      <Txt variant="heading">{title}</Txt>
      <View style={styles.meta}>
        <StateBadge icon={icon} tone={tone} label={state} />
        <Txt variant="caption" tone="mutedForeground">
          {`${author ?? "Someone"} · ${updated}`}
        </Txt>
        {additions === undefined || deletions === undefined ? null : (
          <LineCount additions={additions} deletions={deletions} />
        )}
      </View>
      {branches === undefined ? null : (
        <Txt variant="mono" tone="mutedForeground" numberOfLines={2}>
          {branches}
        </Txt>
      )}
    </View>
  );
}

export function FinishReviewView({
  comments,
  onFinish,
}: {
  readonly comments: number;
  readonly onFinish: () => void;
}) {
  return (
    <Button
      label={comments > 0 ? `Finish review (${comments})` : "Finish review"}
      onPress={onFinish}
    />
  );
}

export function StartItemView({
  kind,
  onStart,
  onHandOff,
}: {
  readonly kind: "issue" | "pull-request";
  readonly onStart: () => void;
  readonly onHandOff?: () => void;
}) {
  return (
    <View style={styles.actions}>
      <Button
        label={kind === "issue" ? "Start a mission" : "Continue in a mission"}
        tone={kind === "issue" ? "primary" : "secondary"}
        style={styles.fill}
        onPress={onStart}
      />
      {onHandOff ? (
        <IconButton icon="handoff" label="Hand off to an agent" tone="filled" onPress={onHandOff} />
      ) : null}
    </View>
  );
}

export function ItemDetailsPartView({ children }: { readonly children: ReactNode }) {
  return <View style={styles.part}>{children}</View>;
}

export function CommitRowView({
  title,
  sha,
  author,
  time,
  onOpen,
}: {
  readonly title: string;
  readonly sha: string;
  readonly author?: string | null;
  readonly time: string;
  readonly onOpen?: () => void;
}) {
  return (
    <Row
      icon="git-commit"
      title={title}
      detail={[sha.slice(0, 7), author, time].filter(Boolean).join(" · ")}
      trail={onOpen ? "open" : undefined}
      onPress={onOpen}
    />
  );
}

export function CommitsView({ children }: { readonly children?: ReactNode }) {
  return <PlainRows>{children}</PlainRows>;
}

export function ItemMenuView({
  open,
  title,
  forge,
  noun,
  closes,
  onOpenWeb,
  onShare,
  onCopy,
  onEdit,
  onToggleOpen,
  onClose,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly forge: string;
  readonly noun: string;
  readonly closes: boolean;
  readonly onOpenWeb: () => void;
  readonly onShare: () => void;
  readonly onCopy: () => void;
  readonly onEdit?: () => void;
  readonly onToggleOpen?: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <Group>
        <Row icon="arrow-up-right" title={`Open on ${forge}`} onPress={onOpenWeb} />
        <Row icon="forward" title="Share" onPress={onShare} />
        <Row icon="clipboard" title="Copy link" onPress={onCopy} />
        {onEdit ? <Row icon="edit" title="Edit" onPress={onEdit} /> : null}
        {onToggleOpen ? (
          <Row
            title={closes ? `Close ${noun}` : `Reopen ${noun}`}
            icon={closes ? "failed" : "undo"}
            tone={closes ? "destructive" : "default"}
            onPress={onToggleOpen}
          />
        ) : null}
      </Group>
    </Sheet>
  );
}

export function HandOffItemView({
  open,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Sheet open={open} title="Hand off to" onClose={onClose}>
      <Group>{children}</Group>
    </Sheet>
  );
}

export function EditItemView({
  title,
  body,
  saving,
  disabled,
  onTitle,
  onBody,
  onSave,
  onClose,
}: {
  readonly title: string;
  readonly body: string;
  readonly saving?: boolean;
  readonly disabled?: boolean;
  readonly onTitle: (title: string) => void;
  readonly onBody: (body: string) => void;
  readonly onSave: () => void;
  readonly onClose: () => void;
}) {
  return (
    <Sheet
      open
      title="Edit"
      onClose={onClose}
      footer={<Button label="Save" busy={saving} disabled={disabled} onPress={onSave} />}
    >
      <View style={styles.form}>
        <Field label="Title" value={title} onChangeText={onTitle} />
        <Field label="Description" area value={body} onChangeText={onBody} />
      </View>
    </Sheet>
  );
}

export function ItemView({
  reference,
  repository,
  refreshing,
  footer,
  head,
  merge,
  tabs,
  sheets,
  onRefresh,
  onMore,
  children,
}: {
  readonly reference: string;
  readonly repository: string;
  readonly refreshing?: boolean;
  readonly footer?: ReactNode;
  readonly head: ReactNode;
  readonly merge?: ReactNode;
  readonly tabs: ReactNode;
  readonly sheets?: ReactNode;
  readonly onRefresh: () => void;
  readonly onMore: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Screen
      onRefresh={onRefresh}
      refreshing={refreshing}
      header={
        <NavBar
          title={reference}
          subtitle={repository}
          actions={<IconButton icon="more" label="More actions" onPress={onMore} />}
        />
      }
      footer={footer}
    >
      {head}
      {merge}
      {tabs}
      {children}
      {sheets}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  form: { paddingHorizontal: 16, gap: 16 },
  head: { paddingHorizontal: 16, paddingBottom: 8, gap: 6 },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  actions: { flexDirection: "row", alignItems: "center", gap: 10 },
  part: { paddingTop: 12 },
});
