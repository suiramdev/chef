import { formatByteSize } from "@chef/client-runtime/format-bytes";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useMission } from "../../../../../model/use-environments";
import {
  FileScreenView,
  FileStatusView,
  ImageFileView,
  TextFileView,
} from "../../../../../screens/env/environmentId/mission/missionId/file-view";
import { toast, toastError } from "../../../../../ui/toast";

export default function FileScreen() {
  const params = useLocalSearchParams<{
    environmentId: string;
    missionId: string;
    repositoryId: string;
    path: string;
  }>();

  const { missionId, repositoryId, path } = params;
  const { environment, mission } = useMission(params.environmentId, missionId);
  const remote = useRemote(
    environment?.key,
    { type: "read-workspace-file", missionId, repositoryId, path },
    "workspace-file",
    { timeoutMs: 60_000 },
  );

  const [draft, setDraft] = useState<string | null>(null);
  const [conflict, setConflict] = useState<"changed" | "deleted" | null>(null);
  const { busy, send } = useSend(environment?.key);
  const file = remote.value?.file;
  const content = file?.content;
  const text = content?.kind === "text" ? content.text : null;
  const changed = draft !== null && draft !== text;
  const editable =
    mission?.archivedAt === null &&
    environment?.state === "connected" &&
    allows(environment, "operate");

  const save = async () => {
    if (draft === null || content?.kind !== "text") return;
    const reply = await send(
      {
        type: "write-workspace-file",
        missionId,
        repositoryId,
        path,
        text: draft,
        version: conflict ? null : content.version,
      },
      "workspace-file-written",
      { timeoutMs: 60_000 },
    );

    if (!reply) return;

    if (reply.result.kind === "conflict") {
      setConflict(reply.result.reason);
      toastError(
        reply.result.reason === "deleted"
          ? "This file was deleted on the server. Save again to put it back."
          : "This file changed on the server. Save again to overwrite it.",
      );

      return;
    }

    await remote.refresh();
    setConflict(null);
    setDraft(null);
    toast("Saved");
  };

  return (
    <FileScreenView
      path={path}
      size={file ? formatByteSize(file.size) : null}
      scroll={content?.kind === "text"}
      changed={changed}
      conflict={conflict !== null}
      busy={busy}
      onCopy={
        text === null
          ? undefined
          : () => void Clipboard.setStringAsync(draft ?? text).then(() => toast("Copied"))
      }
      onDiscard={() => {
        setDraft(null);
        setConflict(null);
        void remote.refresh();
      }}
      onSave={() => void save()}
    >
      {content?.kind === "text" ? (
        <TextFileView
          path={path}
          text={draft ?? content.text}
          editable={editable}
          onText={setDraft}
        />
      ) : content?.kind === "image" ? (
        <ImageFileView path={path} source={`data:${content.mediaType};base64,${content.data}`} />
      ) : (
        <FileStatusView
          state={
            content
              ? content.kind === "too-large"
                ? "too-large"
                : "binary"
              : remote.error
                ? "failed"
                : "loading"
          }
          error={remote.error}
          onRetry={() => void remote.refresh()}
        />
      )}
    </FileScreenView>
  );
}
