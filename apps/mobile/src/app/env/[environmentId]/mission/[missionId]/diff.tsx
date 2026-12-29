import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";

import { diffLines } from "../../../../../model/diff";
import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useMission } from "../../../../../model/use-environments";
import {
  DiffScreenView,
  DiffStatusView,
  DiscardFileView,
} from "../../../../../screens/env/environmentId/mission/missionId/diff-view";
import { DiffLines } from "../../../../../ui/diff-lines";
import { goBack } from "../../../../../ui/screen";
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
    <DiffScreenView
      path={path}
      additions={file?.lineChanges?.additions}
      deletions={file?.lineChanges?.deletions}
      steps={files.length > 1}
      stage={staged ? "Unstage" : file?.status === "conflicted" ? "Mark resolved" : "Stage"}
      staging={pending === "stage" || pending === "unstage"}
      busy={busy}
      onPrevious={at <= 0 ? undefined : () => show(at - 1)}
      onNext={at === -1 || at >= files.length - 1 ? undefined : () => show(at + 1)}
      onStage={writes ? () => void act(staged ? "unstage" : "stage") : undefined}
      onOpen={
        file?.status === "deleted" || !allows(environment, "operate")
          ? undefined
          : () =>
              router.push({
                pathname: "/env/[environmentId]/mission/[missionId]/file",
                params: { environmentId: params.environmentId, missionId, repositoryId, path },
              })
      }
      onDiscard={
        writes && !staged && file?.status !== "conflicted" ? () => setDiscarding(true) : undefined
      }
      sheet={
        <DiscardFileView
          open={discarding}
          name={name}
          untracked={file?.status === "untracked"}
          busy={pending === "discard"}
          onDiscard={() => void act("discard")}
          onClose={() => setDiscarding(false)}
        />
      }
    >
      {!diff.error && lines.length > 0 ? (
        <DiffLines lines={lines} />
      ) : (
        <DiffStatusView
          state={
            diff.error
              ? "failed"
              : !value
                ? "loading"
                : value.original === null && value.modified === null
                  ? "not-text"
                  : "unchanged"
          }
          error={diff.error}
          onRetry={() => void diff.refresh()}
        />
      )}
    </DiffScreenView>
  );
}
