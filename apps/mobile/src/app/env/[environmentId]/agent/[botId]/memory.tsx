import type { AgentMemoryFile } from "@chef/domain";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useRemote, useSend } from "../../../../../model/remote";
import { allows, useEnvironment } from "../../../../../model/use-environments";
import {
  AgentMemoryView,
  MemoryEditorView,
  MemoryFilesView,
  MemoryFileView,
  MemoryStatusView,
} from "../../../../../screens/env/environmentId/agent/botId/memory-view";
import { toast } from "../../../../../ui/toast";

export default function AgentMemoryScreen() {
  const params = useLocalSearchParams<{ environmentId: string; botId: string }>();
  const environment = useEnvironment(params.environmentId);
  const bot = environment?.snapshot?.bots.find((entry) => entry.id === params.botId);
  const remote = useRemote(
    environment?.key,
    { type: "agent-memory", botId: params.botId },
    "agent-memory",
  );

  const { busy, pending, send } = useSend(environment?.key);
  const [open, setOpen] = useState<AgentMemoryFile | null>(null);
  const [text, setText] = useState("");
  const admin = allows(environment, "admin") && environment?.state === "connected";
  const files = remote.value?.files ?? [];

  const change = async (kind: "save" | "delete") => {
    if (!open) return;
    const done =
      kind === "save"
        ? await send(
            { type: "save-agent-memory", botId: params.botId, name: open.name, content: text },
            "agent-memory",
            { tag: kind },
          )
        : await send(
            { type: "delete-agent-memory", botId: params.botId, name: open.name },
            "agent-memory",
            { tag: kind },
          );

    if (!done) return;
    await remote.refresh();
    setOpen(null);
    toast(kind === "save" ? "Saved" : "Deleted");
  };

  return (
    <AgentMemoryView
      agent={bot?.name ?? "this agent"}
      refreshing={remote.loading}
      onRefresh={() => void remote.refresh()}
      editor={
        <MemoryEditorView
          open={open !== null}
          name={open?.name}
          text={text}
          editable={admin}
          saving={pending === "save"}
          deleting={pending === "delete"}
          busy={busy}
          unchanged={text === open?.content}
          onText={setText}
          onSave={() => void change("save")}
          onDelete={() => void change("delete")}
          onClose={() => setOpen(null)}
        />
      }
    >
      {remote.error || files.length === 0 ? (
        <MemoryStatusView
          state={remote.error ? "failed" : remote.value ? "empty" : "loading"}
          error={remote.error}
          onRetry={() => void remote.refresh()}
        />
      ) : (
        <MemoryFilesView>
          {files.map((file) => (
            <MemoryFileView
              key={file.name}
              name={file.name}
              text={file.content}
              onOpen={() => {
                setOpen(file);
                setText(file.content ?? "");
              }}
            />
          ))}
        </MemoryFilesView>
      )}
    </AgentMemoryView>
  );
}
