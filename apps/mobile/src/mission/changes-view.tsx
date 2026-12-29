import type { ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed, useColors } from "../lib/theme";
import { Button, ChipStrip, IconButton, Switch } from "../ui/controls";
import { LineCount } from "../ui/diff-lines-view";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Field } from "../ui/field";
import { Icon, type IconName } from "../ui/icon";
import { Group, Note, PlainRows, Row, SectionHeader } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

const letters = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  untracked: "U",
  conflicted: "!",
};

const subjectLimit = 72;

const gitIcons = {
  fetch: "cloud-download",
  pull: "git-pull",
  push: "git-push",
} as const satisfies Record<string, IconName>;

export type SyncKind = keyof typeof gitIcons;

export function ChangedFileView({
  path,
  status,
  staged,
  additions,
  deletions,
  busy = false,
  onOpen,
  onToggle,
}: {
  readonly path: string;
  readonly status: keyof typeof letters;
  readonly staged: boolean;
  readonly additions?: number;
  readonly deletions?: number;
  readonly busy?: boolean;
  readonly onOpen: () => void;
  readonly onToggle?: () => void;
}) {
  const styles = useStyles();
  const name = path.split("/").at(-1) ?? path;
  const folder = path.split("/").slice(0, -1).join("/");

  return (
    <View style={styles.file}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${status} ${path}`}
        onPress={onOpen}
        style={styles.fileMain}
      >
        <Txt
          variant="mono"
          tone={
            status === "added" || status === "untracked"
              ? "added"
              : status === "deleted" || status === "conflicted"
                ? "removed"
                : "modified"
          }
          style={styles.letter}
        >
          {letters[status]}
        </Txt>
        <View style={styles.fill}>
          <Txt variant="item" numberOfLines={1}>
            {name}
          </Txt>
          {folder ? (
            <Txt variant="caption" tone="mutedForeground" numberOfLines={1}>
              {folder}
            </Txt>
          ) : null}
        </View>
        {additions === undefined || deletions === undefined ? null : (
          <LineCount additions={additions} deletions={deletions} />
        )}
      </Pressable>
      {onToggle ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${staged ? "Unstage" : "Stage"} ${name}`}
          accessibilityState={{ checked: staged, disabled: busy }}
          disabled={busy}
          onPress={onToggle}
          style={styles.toggle}
        >
          <View style={[styles.check, staged && styles.checked]}>
            {staged ? <Icon icon="check" size={16} tone="primaryForeground" /> : null}
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

export function CommitSheetView({
  open,
  count,
  message,
  push,
  amend,
  canPush,
  lastCommit,
  everything,
  writing = false,
  busy,
  onMessage,
  onWrite,
  onPush,
  onAmend,
  onCommit,
  onClose,
}: {
  readonly open: boolean;
  readonly count: number;
  readonly message: string;
  readonly push: boolean;
  readonly amend: boolean;
  readonly canPush: boolean;
  readonly lastCommit?: string;
  readonly everything?: boolean;
  readonly writing?: boolean;
  readonly busy?: boolean;
  readonly onMessage: (message: string) => void;
  readonly onWrite: () => void;
  readonly onPush: (push: boolean) => void;
  readonly onAmend: (amend: boolean) => void;
  readonly onCommit: () => void;
  readonly onClose: () => void;
}) {
  const subject = message.split("\n")[0] ?? "";

  return (
    <Sheet
      open={open}
      title={amend ? "Amend last commit" : `Commit ${count} ${count === 1 ? "file" : "files"}`}
      onClose={onClose}
      footer={
        <Button
          label={amend ? "Amend" : push ? "Commit and push" : "Commit"}
          busy={busy}
          disabled={message.trim() === ""}
          onPress={onCommit}
        />
      }
    >
      <View style={sheetStyles.form}>
        <Field
          label="Message"
          area
          value={message}
          onChangeText={onMessage}
          autoCapitalize="none"
          warning={
            subject.length > subjectLimit
              ? `The first line is ${subject.length} characters. ${subjectLimit} is the usual limit.`
              : null
          }
          help={`${subject.length} of ${subjectLimit}`}
          action={
            <IconButton
              icon="enhance"
              label={writing ? "Stop writing" : "Write the message"}
              busy={writing}
              onPress={onWrite}
            />
          }
        />
      </View>
      <Group>
        {canPush ? (
          <Row
            title="Push after committing"
            tone={amend ? "dim" : "default"}
            control={
              <Switch
                label="Push after committing"
                value={push && !amend}
                disabled={amend}
                onChange={onPush}
              />
            }
          />
        ) : null}
        {lastCommit === undefined ? null : (
          <Row
            title="Amend last commit"
            detail={lastCommit}
            detailLines={1}
            control={<Switch label="Amend last commit" value={amend} onChange={onAmend} />}
          />
        )}
      </Group>
      {everything ? <Note>Nothing is staged, so every change is included.</Note> : null}
    </Sheet>
  );
}

export function ChangesStatusView({
  error,
  onRetry,
}: {
  readonly error?: string | null;
  readonly onRetry: () => void;
}) {
  return error ? (
    <Problem message={error} onRetry={onRetry} />
  ) : (
    <Loading label="Reading Git changes" />
  );
}

export function BranchView({
  name,
  state,
  sync,
  syncing,
  busy,
  onSync,
  onMore,
}: {
  readonly name: string;
  readonly state: string;
  readonly sync?: string;
  readonly syncing?: boolean;
  readonly busy?: boolean;
  readonly onSync: () => void;
  readonly onMore?: () => void;
}) {
  const styles = useStyles();

  return (
    <View style={styles.branch}>
      <Icon icon="git-branch" tone="mutedForeground" />
      <View style={styles.fill}>
        <Txt variant="mono" numberOfLines={1} selectable>
          {name}
        </Txt>
        <Txt variant="caption" tone="mutedForeground">
          {state}
        </Txt>
      </View>
      {sync ? (
        <Button
          label={sync}
          size="sm"
          tone="secondary"
          busy={syncing}
          disabled={busy}
          onPress={onSync}
        />
      ) : null}
      {onMore ? <IconButton icon="more" label="Branch actions" onPress={onMore} /> : null}
    </View>
  );
}

export function ChangeSectionView({
  title,
  count,
  action,
  busy,
  onAll,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly action: "Stage all" | "Unstage all";
  readonly busy?: boolean;
  readonly onAll?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <>
      <SectionHeader
        title={title}
        count={count}
        action={
          onAll ? (
            <Button label={action} size="sm" tone="ghost" disabled={busy} onPress={onAll} />
          ) : null
        }
      />
      {children}
    </>
  );
}

export function ChangeRequestView({
  heading,
  icon = "pull-request",
  title,
  detail,
  dim = false,
  opens = false,
  onOpen,
}: {
  readonly heading: string;
  readonly icon?: "pull-request" | "warning";
  readonly title: string;
  readonly detail?: string;
  readonly dim?: boolean;
  readonly opens?: boolean;
  readonly onOpen?: () => void;
}) {
  return (
    <>
      <SectionHeader title={heading} />
      <PlainRows>
        <Row
          icon={icon}
          title={title}
          detail={detail}
          tone={dim ? "dim" : "default"}
          trail={opens ? "forward" : undefined}
          onPress={onOpen}
        />
      </PlainRows>
    </>
  );
}

export function RepositoryChangesView({
  branch,
  empty,
  readOnly,
  request,
  refreshing,
  commitDisabled,
  sheets,
  onRefresh,
  onCommit,
  children,
}: {
  readonly branch: ReactNode;
  readonly empty?: boolean;
  readonly readOnly?: "no-access" | "for-now";
  readonly request?: ReactNode;
  readonly refreshing: boolean;
  readonly commitDisabled?: boolean;
  readonly sheets?: ReactNode;
  readonly onRefresh: () => void;
  readonly onCommit?: () => void;
  readonly children?: ReactNode;
}) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.fill}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.mutedForeground}
            onRefresh={onRefresh}
          />
        }
      >
        {branch}
        {empty ? (
          <Empty
            icon="diff"
            title="No changes in this workspace"
            detail="Edits made by you or the agent show up here."
          />
        ) : null}
        {children}
        {request}
        {readOnly ? (
          <Note>
            {readOnly === "no-access"
              ? "Read-only: this phone was paired without Git access."
              : "Read-only for now."}
          </Note>
        ) : null}
      </ScrollView>
      {onCommit ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Button label="Commit" icon="git-commit" disabled={commitDisabled} onPress={onCommit} />
        </View>
      ) : null}
      {sheets}
    </View>
  );
}

export function BranchSheetView({
  open,
  name,
  ahead,
  behind,
  discardable,
  running,
  busy = false,
  onSync,
  onDiscard,
  onClose,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly ahead: number;
  readonly behind: number;
  readonly discardable: number;
  readonly running?: string | null;
  readonly busy?: boolean;
  readonly onSync: (kind: SyncKind) => void;
  readonly onDiscard: () => void;
  readonly onClose: () => void;
}) {
  const styles = useStyles();

  return (
    <Sheet open={open} title={name} onClose={onClose}>
      <Group>
        {(["fetch", "pull", "push"] as const).map((kind) => (
          <Row
            key={kind}
            icon={gitIcons[kind]}
            title={{ fetch: "Fetch", pull: "Pull", push: "Push" }[kind]}
            value={
              running === kind
                ? "Working…"
                : String({ fetch: 0, pull: behind, push: ahead }[kind] || "")
            }
            tone={busy ? "dim" : "default"}
            onPress={busy ? undefined : () => onSync(kind)}
          />
        ))}
      </Group>
      {discardable > 0 ? (
        <>
          <View style={styles.gap} />
          <Group>
            <Row
              icon="undo"
              title="Discard all changes"
              detail={`${discardable} not staged. This can’t be undone.`}
              tone="destructive"
              onPress={onDiscard}
            />
          </Group>
        </>
      ) : null}
    </Sheet>
  );
}

export function DiscardView({
  open,
  count,
  busy,
  onDiscard,
  onClose,
}: {
  readonly open: boolean;
  readonly count: number;
  readonly busy?: boolean;
  readonly onDiscard: () => void;
  readonly onClose: () => void;
}) {
  const styles = useStyles();

  return (
    <Sheet
      open={open}
      title="Discard all changes?"
      onClose={onClose}
      footer={
        <Button
          label={`Discard ${count} ${count === 1 ? "change" : "changes"}`}
          tone="destructive"
          busy={busy}
          onPress={onDiscard}
        />
      }
    >
      <Txt tone="mutedForeground" style={styles.words}>
        Unstaged edits go back to the last commit and new files are deleted. This can’t be undone.
      </Txt>
    </Sheet>
  );
}

export function NoWorkspaceView() {
  return (
    <Empty
      icon="diff"
      title="No workspace"
      detail="This mission has no repository, so there is nothing to compare."
    />
  );
}

export function MissionChangesView({
  choices,
  children,
}: {
  readonly choices?: ReactNode;
  readonly children: ReactNode;
}) {
  const styles = useStyles();

  return (
    <View style={styles.fill}>
      {choices ? <ChipStrip>{choices}</ChipStrip> : null}
      {children}
    </View>
  );
}

const sheetStyles = StyleSheet.create({ form: { paddingHorizontal: 16, paddingBottom: 14 } });

const useStyles = themed((colors) =>
  StyleSheet.create({
    fill: { flex: 1, minWidth: 0 },
    content: { paddingBottom: 24 },
    branch: {
      minHeight: 60,
      margin: 16,
      marginBottom: 4,
      paddingLeft: 14,
      paddingRight: 6,
      paddingVertical: 8,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
    },
    file: { minHeight: 56, flexDirection: "row", alignItems: "center", paddingLeft: 16 },
    fileMain: {
      flex: 1,
      minWidth: 0,
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    letter: { width: 18 },
    toggle: { width: 52, height: 56, alignItems: "center", justifyContent: "center" },
    check: {
      width: 24,
      height: 24,
      borderRadius: 8,
      borderWidth: 1.5,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    checked: { backgroundColor: colors.primary, borderColor: colors.primary },
    footer: {
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    gap: { height: 12 },
    words: { paddingHorizontal: 20, paddingBottom: 8 },
  }),
);
