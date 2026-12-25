import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";

import { diffLines } from "../../../../../model/diff";
import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useMission } from "../../../../../model/use-environments";
import { Button, IconButton } from "../../../../../ui/controls";
import { DiffLines, LineCount } from "../../../../../ui/diff-lines";
import { Empty, Loading, Problem } from "../../../../../ui/feedback";
import { goBack, NavBar, Screen } from "../../../../../ui/screen";
import { Sheet } from "../../../../../ui/sheet";
import { Txt } from "../../../../../ui/text";
import { toast } from "../../../../../ui/toast";

export default function DiffScreen() {
  const params = useLocalSearchParams<{
    environmentId: string;
    missionId: string;
    repositoryId: string;
    path: string;
    staged: string;
  }>();

  const { missionId, repositoryId, path } = params;
  const staged = params.staged === "1";
  const { environment, mission } = useMission(params.environmentId, missionId);
  const [discarding, setDiscarding] = useState(false);
  const diff = useRemote(
    environment?.key,
    { type: "workspace-file-diff", missionId, repositoryId, path, staged },
    "workspace-file-diff",
    { timeoutMs: 30_000, refreshOn: mission?.lastActivityAt },
  );

  const changes = useRemote(
    environment?.key,
    { type: "workspace-changes", missionId, repositoryId },
    "workspace-changes",
    { timeoutMs: 30_000 },
  );

  const { busy, pending, send } = useSend(environment?.key);
  const files = changes.value?.changes.files ?? [];
  const at = files.findIndex((file) => file.path === path && file.staged === staged);
  const file = files[at];
  const value = diff.value?.diff;
  const lines = useMemo(
    () => (value ? diffLines(value.original ?? "", value.modified ?? "") : []),
    [value],
  );

  const writes =
    allows(environment, "git") &&
    environment?.state === "connected" &&
    mission?.archivedAt === null;

  const show = (index: number) => {
    const next = files[index];

    if (next) router.setParams({ path: next.path, staged: next.staged ? "1" : "0" });
  };

  const act = async (kind: "stage" | "unstage" | "discard") => {
    const done = await send(
      { type: "workspace-git", missionId, repositoryId, action: { kind, paths: [path] } },
      "workspace-changes",
      { tag: kind, timeoutMs: 60_000 },
    );

    if (!done) return;
    void changes.refresh();
    setDiscarding(false);
    toast({ stage: "Staged", unstage: "Unstaged", discard: "Changes discarded" }[kind]);
    goBack();
  };

  const name = path.split("/").at(-1) ?? path;

  return (
    <Screen
      header={
        <NavBar
          title={name}
          detail={
            <View style={styles.sub}>
              <Txt variant="caption" tone="mutedForeground" numberOfLines={1} style={styles.shrink}>
                {path.split("/").slice(0, -1).join("/") || "Repository root"}
              </Txt>
              {file?.lineChanges ? <LineCount {...file.lineChanges} /> : null}
            </View>
          }
          actions={
            files.length > 1 ? (
              <>
                <IconButton
                  icon="chevron-up"
                  label="Previous file"
                  disabled={at <= 0}
                  onPress={() => show(at - 1)}
                />
                <IconButton
                  icon="disclosure"
                  label="Next file"
                  disabled={at === -1 || at >= files.length - 1}
                  onPress={() => show(at + 1)}
                />
              </>
            ) : null
          }
        />
      }
      footer={
        <View style={styles.actions}>
          {writes ? (
            <Button
              label={staged ? "Unstage" : file?.status === "conflicted" ? "Mark resolved" : "Stage"}
              tone="secondary"
              busy={pending === "stage" || pending === "unstage"}
              disabled={busy}
              style={styles.fill}
              onPress={() => void act(staged ? "unstage" : "stage")}
            />
          ) : null}
          {file?.status === "deleted" || !allows(environment, "operate") ? null : (
            <Button
              label="Open file"
              tone="secondary"
              style={styles.fill}
              onPress={() =>
                router.push({
                  pathname: "/env/[environmentId]/mission/[missionId]/file",
                  params: { environmentId: params.environmentId, missionId, repositoryId, path },
                })
              }
            />
          )}
          {writes && !staged && file?.status !== "conflicted" ? (
            <Button
              label="Discard"
              tone="destructive"
              disabled={busy}
              style={styles.fill}
              onPress={() => setDiscarding(true)}
            />
          ) : null}
        </View>
      }
    >
      {diff.error ? (
        <Problem message={diff.error} onRetry={() => void diff.refresh()} />
      ) : !value ? (
        <Loading label="Reading the diff" />
      ) : lines.length > 0 ? (
        <DiffLines lines={lines} />
      ) : (
        <Empty
          icon="diff"
          title={
            value.original === null && value.modified === null
              ? "Not a text file"
              : "No text changes"
          }
        />
      )}
      <Sheet
        open={discarding}
        title={`Discard ${name}?`}
        onClose={() => setDiscarding(false)}
        footer={
          <Button
            label={file?.status === "untracked" ? "Delete file" : "Discard changes"}
            tone="destructive"
            busy={pending === "discard"}
            onPress={() => void act("discard")}
          />
        }
      >
        <Txt tone="mutedForeground" style={styles.words}>
          This can’t be undone.
        </Txt>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shrink: { flexShrink: 1 },
  sub: { flexDirection: "row", gap: 8 },
  actions: { flexDirection: "row", gap: 10 },
  words: { paddingHorizontal: 20, paddingBottom: 8 },
});
