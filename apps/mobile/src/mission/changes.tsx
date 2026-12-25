import { changeRequestReference, forgeCopy } from "@chef/client-runtime/forge-copy";
import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import { forgeRepositoryTarget } from "@chef/client-runtime/forge-repository";
import type {
  Mission,
  Project,
  PullRequest,
  WorkspaceBranch,
  WorkspaceChanges,
  WorkspaceGitAction,
} from "@chef/domain";
import { Option } from "effect";
import { router } from "expo-router";
import { openBrowserAsync } from "expo-web-browser";
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { themed, useColors } from "../lib/theme";
import { environments, type EnvironmentView } from "../model/environments";
import { messageOf, useRemote, useSend } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { Button, Chip, ChipStrip, IconButton, Switch } from "../ui/controls";
import { LineCount } from "../ui/diff-lines";
import { Empty, Loading, Problem } from "../ui/feedback";
import { Field } from "../ui/field";
import { Icon, type IconName } from "../ui/icon";
import { Group, Note, PlainRows, Row, SectionHeader } from "../ui/list";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";
import { toast, toastError } from "../ui/toast";

export type ChangedFile = WorkspaceChanges["files"][number];

const letters: Record<ChangedFile["status"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  untracked: "U",
  conflicted: "!",
};

const subjectLimit = 72;

const doneMessages: Record<WorkspaceGitAction["kind"], string> = {
  stage: "Staged",
  unstage: "Unstaged",
  discard: "Changes discarded",
  commit: "Committed",
  push: "Pushed",
  pull: "Pulled",
  fetch: "Fetched",
};

function branchState(branch: WorkspaceBranch): string {
  if (!branch.name) return "Detached HEAD";
  if (!branch.upstream) return "Not published";
  const parts = [
    branch.ahead > 0 ? `${branch.ahead} to push` : null,
    branch.behind > 0 ? `${branch.behind} to pull` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : "Up to date";
}

function syncOf(branch: WorkspaceBranch): { kind: "push" | "pull"; label: string } | null {
  if (!branch.name) return null;
  if (!branch.upstream) return branch.publishRemote ? { kind: "push", label: "Publish" } : null;
  if (branch.behind > 0) return { kind: "pull", label: `Pull ${branch.behind}` };
  if (branch.ahead > 0) return { kind: "push", label: `Push ${branch.ahead}` };

  return null;
}

function FileRow({
  file,
  readOnly,
  busy,
  onOpen,
  onToggle,
}: {
  readonly file: ChangedFile;
  readonly readOnly: boolean;
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onToggle: () => void;
}) {
  const styles = useStyles();
  const name = file.path.split("/").at(-1) ?? file.path;
  const folder = file.path.split("/").slice(0, -1).join("/");

  return (
    <View style={styles.file}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${file.status} ${file.path}`}
        onPress={onOpen}
        style={styles.fileMain}
      >
        <Txt
          variant="mono"
          tone={
            file.status === "added" || file.status === "untracked"
              ? "added"
              : file.status === "deleted" || file.status === "conflicted"
                ? "removed"
                : "modified"
          }
          style={styles.letter}
        >
          {letters[file.status]}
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
        {file.lineChanges ? <LineCount {...file.lineChanges} /> : null}
      </Pressable>
      {readOnly ? null : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${file.staged ? "Unstage" : "Stage"} ${name}`}
          accessibilityState={{ checked: file.staged, disabled: busy }}
          disabled={busy}
          onPress={onToggle}
          style={styles.toggle}
        >
          <View style={[styles.check, file.staged && styles.checked]}>
            {file.staged ? <Icon icon="check" size={16} tone="primaryForeground" /> : null}
          </View>
        </Pressable>
      )}
    </View>
  );
}

function CommitSheet({
  open,
  environment,
  missionId,
  repositoryId,
  staged,
  total,
  branch,
  busy,
  onClose,
  onCommit,
}: {
  readonly open: boolean;
  readonly environment: EnvironmentView;
  readonly missionId: string;
  readonly repositoryId: string;
  readonly staged: number;
  readonly total: number;
  readonly branch: WorkspaceBranch;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onCommit: (action: Extract<WorkspaceGitAction, { kind: "commit" }>) => void;
}) {
  const [message, setMessage] = useState("");
  const [push, setPush] = useState(true);
  const [amend, setAmend] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const subject = message.split("\n")[0] ?? "";
  const count = staged || total;

  const write = async () => {
    if (writing) {
      void environments
        .call(
          environment.key,
          { type: "cancel-commit-message", requestId: writing },
          "commit-message-cancelled",
        )
        .catch(() => undefined);

      setWriting(null);

      return;
    }

    const requestId = globalThis.crypto.randomUUID();
    setWriting(requestId);

    await environments
      .call(
        environment.key,
        { type: "generate-commit-message", requestId, missionId, repositoryId, draft: message },
        "commit-message-generated",
        90_000,
      )
      .then(
        (reply) => setMessage(reply.message),
        (cause: unknown) => toastError(messageOf(cause)),
      );

    setWriting(null);
  };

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
          onPress={() =>
            onCommit({ kind: "commit", message: message.trim(), amend, push: push && !amend })
          }
        />
      }
    >
      <View style={sheetStyles.form}>
        <Field
          label="Message"
          area
          value={message}
          onChangeText={setMessage}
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
              busy={writing !== null}
              onPress={() => void write()}
            />
          }
        />
      </View>
      <Group>
        {branch.publishRemote || branch.upstream ? (
          <Row
            title="Push after committing"
            tone={amend ? "dim" : "default"}
            control={
              <Switch
                label="Push after committing"
                value={push && !amend}
                disabled={amend}
                onChange={setPush}
              />
            }
          />
        ) : null}
        {branch.lastCommit ? (
          <Row
            title="Amend last commit"
            detail={branch.lastCommit.subject}
            detailLines={1}
            control={
              <Switch
                label="Amend last commit"
                value={amend}
                onChange={(next) => {
                  setAmend(next);

                  if (next && message.trim() === "") setMessage(branch.lastCommit?.message ?? "");
                }}
              />
            }
          />
        ) : null}
      </Group>
      {staged === 0 && total > 0 && !amend ? (
        <Note>Nothing is staged, so every change is included.</Note>
      ) : null}
    </Sheet>
  );
}

function openPullRequest(
  environment: EnvironmentView,
  project: Project | null,
  repositoryId: string,
  { number, url }: Pick<PullRequest, "number" | "url">,
): void {
  const repository = project?.repositories.find((entry) => entry.id === repositoryId);
  const target = repository ? Option.getOrUndefined(forgeRepositoryTarget(repository)) : undefined;

  if (target)
    router.push({
      pathname: "/env/[environmentId]/item/[itemId]",
      params: {
        environmentId: environmentParam(environment),
        itemId: forgeItemId({ ...target, kind: "pull-request", number }),
      },
    });
  else void openBrowserAsync(url);
}

function RepositoryChanges({
  environment,
  mission,
  project,
  repositoryId,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
  readonly repositoryId: string;
}) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<"commit" | "branch" | "discard" | null>(null);
  const missionId = mission.id;
  const remote = useRemote(
    environment.key,
    { type: "workspace-changes", missionId, repositoryId },
    "workspace-changes",
    { timeoutMs: 30_000, refreshOn: mission.lastActivityAt },
  );

  const requests = useRemote(
    environment.key,
    { type: "mission-pull-requests", missionId },
    "mission-pull-requests",
    { timeoutMs: 30_000 },
  );

  const { busy, pending, send } = useSend(environment.key);
  const changes = remote.value?.changes;
  const readOnly =
    mission.archivedAt !== null || environment.state !== "connected" || !allows(environment, "git");

  if (!changes)
    return remote.error ? (
      <Problem message={remote.error} onRetry={() => void remote.refresh()} />
    ) : (
      <Loading label="Reading Git changes" />
    );

  const act = async (action: WorkspaceGitAction): Promise<boolean> => {
    const reply = await send(
      { type: "workspace-git", missionId, repositoryId, action },
      "workspace-changes",
      { tag: action.kind, timeoutMs: 120_000 },
    );

    await remote.refresh();

    if (!reply) return false;
    if (action.kind !== "stage" && action.kind !== "unstage") toast(doneMessages[action.kind]);
    if (action.kind === "push" || action.kind === "commit") void requests.refresh();

    return true;
  };

  const { branch, files } = changes;
  const staged = files.filter((file) => file.staged);
  const unstaged = files.filter((file) => !file.staged);
  const discardable = unstaged.filter((file) => file.status !== "conflicted");
  const sync = syncOf(branch);
  const request = requests.value?.pullRequests.find((entry) => entry.repositoryId === repositoryId);
  const copy = forgeCopy(request?.provider);
  const found = request?.result.status === "found" ? request.result.pullRequest : null;
  const paths = (group: ReadonlyArray<ChangedFile>) => [...new Set(group.map((file) => file.path))];
  const params = { environmentId: environmentParam(environment), missionId };

  const section = (title: string, group: ReadonlyArray<ChangedFile>, kind: "stage" | "unstage") =>
    group.length === 0 ? null : (
      <>
        <SectionHeader
          title={title}
          count={group.length}
          action={
            readOnly ? null : (
              <Button
                label={kind === "stage" ? "Stage all" : "Unstage all"}
                size="sm"
                tone="ghost"
                disabled={busy}
                onPress={() => void act({ kind, paths: paths(group) })}
              />
            )
          }
        />
        {group.map((file) => (
          <FileRow
            key={`${file.staged}:${file.path}`}
            file={file}
            readOnly={readOnly}
            busy={busy}
            onOpen={() =>
              router.push({
                pathname: "/env/[environmentId]/mission/[missionId]/diff",
                params: {
                  ...params,
                  repositoryId,
                  path: file.path,
                  staged: file.staged ? "1" : "0",
                },
              })
            }
            onToggle={() =>
              void act({ kind: file.staged ? "unstage" : "stage", paths: [file.path] })
            }
          />
        ))}
      </>
    );

  return (
    <View style={styles.fill}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={remote.loading}
            tintColor={colors.mutedForeground}
            onRefresh={() => void remote.refresh()}
          />
        }
      >
        <View style={styles.branch}>
          <Icon icon="git-branch" tone="mutedForeground" />
          <View style={styles.fill}>
            <Txt variant="mono" numberOfLines={1} selectable>
              {branch.name ?? "Detached HEAD"}
            </Txt>
            <Txt variant="caption" tone="mutedForeground">
              {branchState(branch)}
            </Txt>
          </View>
          {sync && !readOnly ? (
            <Button
              label={sync.label}
              size="sm"
              tone="secondary"
              busy={pending === sync.kind}
              disabled={busy}
              onPress={() => void act({ kind: sync.kind })}
            />
          ) : null}
          {readOnly ? null : (
            <IconButton icon="more" label="Branch actions" onPress={() => setSheet("branch")} />
          )}
        </View>
        {files.length === 0 ? (
          <Empty
            icon="diff"
            title="No changes in this workspace"
            detail="Edits made by you or the agent show up here."
          />
        ) : null}
        {section("Staged", staged, "unstage")}
        {section(staged.length > 0 ? "Not staged" : "Changes", unstaged, "stage")}
        {request &&
        request.result.status !== "not-github" &&
        request.result.status !== "detached" ? (
          <>
            <SectionHeader title={copy.Request} />
            <PlainRows>
              {found ? (
                <Row
                  icon="pull-request"
                  title={found.title}
                  detail={`${changeRequestReference(request.provider, found.number)}, ${found.state}`}
                  trail="forward"
                  onPress={() => openPullRequest(environment, project, repositoryId, found)}
                />
              ) : request.result.status === "none" ? (
                <Row
                  icon="pull-request"
                  title={`Create a ${copy.request}`}
                  detail={branch.upstream ? "From this branch" : "Publish the branch first"}
                  tone={branch.upstream && !readOnly ? "default" : "dim"}
                  trail="forward"
                  onPress={
                    branch.upstream && !readOnly
                      ? () =>
                          router.push({
                            pathname: "/env/[environmentId]/mission/[missionId]/pull-request",
                            params: { ...params, repositoryId },
                          })
                      : undefined
                  }
                />
              ) : (
                <Row
                  icon="warning"
                  title={`${copy.Requests} unavailable`}
                  detail={
                    request.result.status === "unavailable" ? request.result.message : undefined
                  }
                />
              )}
            </PlainRows>
          </>
        ) : null}
        {readOnly && files.length > 0 ? (
          <Note>
            {mission.archivedAt === null && environment.state === "connected"
              ? "Read-only: this phone was paired without Git access."
              : "Read-only for now."}
          </Note>
        ) : null}
      </ScrollView>
      {!readOnly && (files.length > 0 || branch.lastCommit) ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Button
            label="Commit"
            icon="git-commit"
            disabled={busy || files.length === 0}
            onPress={() => setSheet("commit")}
          />
        </View>
      ) : null}
      <CommitSheet
        open={sheet === "commit"}
        environment={environment}
        missionId={missionId}
        repositoryId={repositoryId}
        staged={staged.length}
        total={files.length}
        branch={branch}
        busy={pending === "commit"}
        onClose={() => setSheet(null)}
        onCommit={(action) => void act(action).then((done) => done && setSheet(null))}
      />
      <Sheet
        open={sheet === "branch"}
        title={branch.name ?? "Detached HEAD"}
        onClose={() => setSheet(null)}
      >
        <Group>
          {(["fetch", "pull", "push"] as const).map((kind) => (
            <Row
              key={kind}
              icon={gitIcons[kind]}
              title={{ fetch: "Fetch", pull: "Pull", push: "Push" }[kind]}
              value={
                pending === kind
                  ? "Working…"
                  : String({ fetch: 0, pull: branch.behind, push: branch.ahead }[kind] || "")
              }
              tone={busy ? "dim" : "default"}
              onPress={busy ? undefined : () => void act({ kind }).then(() => setSheet(null))}
            />
          ))}
        </Group>
        {discardable.length > 0 ? (
          <>
            <View style={styles.gap} />
            <Group>
              <Row
                icon="undo"
                title="Discard all changes"
                detail={`${discardable.length} not staged. This can’t be undone.`}
                tone="destructive"
                onPress={() => setSheet("discard")}
              />
            </Group>
          </>
        ) : null}
      </Sheet>
      <Sheet
        open={sheet === "discard"}
        title="Discard all changes?"
        onClose={() => setSheet(null)}
        footer={
          <Button
            label={`Discard ${discardable.length} ${discardable.length === 1 ? "change" : "changes"}`}
            tone="destructive"
            busy={pending === "discard"}
            onPress={() =>
              void act({ kind: "discard", paths: paths(discardable) }).then(() => setSheet(null))
            }
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          Unstaged edits go back to the last commit and new files are deleted. This can’t be undone.
        </Txt>
      </Sheet>
    </View>
  );
}

const gitIcons = {
  fetch: "cloud-download",
  pull: "git-pull",
  push: "git-push",
} as const satisfies Record<string, IconName>;

export function MissionChangesTab({
  environment,
  mission,
  project,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
}) {
  const styles = useStyles();
  const [chosen, setChosen] = useState<string | null>(null);
  const active =
    mission.workspaces.find((workspace) => workspace.repositoryId === chosen) ??
    mission.workspaces[0];

  if (!active)
    return (
      <Empty
        icon="diff"
        title="No workspace"
        detail="This mission has no repository, so there is nothing to compare."
      />
    );

  return (
    <View style={styles.fill}>
      {mission.workspaces.length > 1 ? (
        <ChipStrip>
          {mission.workspaces.map(({ repositoryId }) => (
            <Chip
              key={repositoryId}
              label={
                project?.repositories.find((repository) => repository.id === repositoryId)?.name ??
                "Repository"
              }
              active={repositoryId === active.repositoryId}
              onPress={() => setChosen(repositoryId)}
            />
          ))}
        </ChipStrip>
      ) : null}
      <RepositoryChanges
        key={active.repositoryId}
        environment={environment}
        mission={mission}
        project={project}
        repositoryId={active.repositoryId}
      />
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
