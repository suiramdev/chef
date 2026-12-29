import { type AgentMemoryFile, agentMemoryFileLimit, type Bot } from "@chef/domain";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import {
  AgentMemoryView,
  DeleteMemoryDialog,
  MemoryDialog,
  MemoryError,
  MemoryFormView,
  MemoryList,
  MemoryLoading,
  MemoryRow,
  NoMemory,
} from "./AgentMemoryView";

type MemoryLoad =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; files: ReadonlyArray<AgentMemoryFile> };

function headline(content: string | null): string | null {
  const line = content
    ?.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .split(/\r?\n/)
    .map((item) => item.replace(/^\s*(?:#+|[-*>]|\d+\.)\s*/, "").trim())
    .find((item) => item.length > 0);

  return line ?? null;
}

const updated = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function useAgentMemory(botId: string) {
  const [load, setLoad] = useState<MemoryLoad>({ status: "loading" });

  const refresh = useCallback(async () => {
    setLoad({ status: "loading" });

    try {
      setLoad({ status: "ready", files: await desktop.agentMemory(botId) });
    } catch (failure) {
      setLoad({ status: "error", message: userMessage(failure) });
    }
  }, [botId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    load,
    refresh,
    settle: (files: ReadonlyArray<AgentMemoryFile>) => setLoad({ status: "ready", files }),
  };
}

export function AgentMemorySection({ agent }: { agent: Bot }) {
  const { load, refresh, settle } = useAgentMemory(agent.id);
  const [editing, setEditing] = useState<AgentMemoryFile | null>(null);
  const [deleting, setDeleting] = useState<AgentMemoryFile | null>(null);

  function remove(file: AgentMemoryFile) {
    setDeleting(null);

    desktop.deleteAgentMemory(agent.id, file.name).then(
      (files) => {
        settle(files);
        toast.success("Memory deleted");
      },
      (failure) => toast.error(userMessage(failure)),
    );
  }

  return (
    <AgentMemoryView
      agentName={agent.name}
      onRefresh={load.status === "ready" ? () => void refresh() : undefined}
      dialogs={
        <>
          <MemoryDialog open={editing !== null} onClose={() => setEditing(null)}>
            {editing && (
              <MemoryForm
                key={editing.name}
                agent={agent}
                file={editing}
                onSaved={(files) => {
                  settle(files);
                  setEditing(null);
                }}
              />
            )}
          </MemoryDialog>
          <DeleteMemoryDialog
            open={deleting !== null}
            agentName={agent.name}
            title={deleting && (headline(deleting.content) ?? deleting.name)}
            onClose={() => setDeleting(null)}
            onDelete={() => deleting && remove(deleting)}
          />
        </>
      }
    >
      {load.status === "loading" ? (
        <MemoryLoading />
      ) : load.status === "error" ? (
        <MemoryError message={load.message} onRetry={() => void refresh()} />
      ) : load.files.length === 0 ? (
        <NoMemory agentName={agent.name} />
      ) : (
        <MemoryList agentName={agent.name}>
          {load.files.map((file) => (
            <MemoryRow
              key={file.name}
              title={headline(file.content) ?? file.name}
              name={file.name}
              updated={updated.format(new Date(file.updatedAt))}
              editable={file.content !== null}
              onEdit={() => setEditing(file)}
              onDelete={() => setDeleting(file)}
            />
          ))}
        </MemoryList>
      )}
    </AgentMemoryView>
  );
}

function MemoryForm({
  agent,
  file,
  onSaved,
}: {
  agent: Bot;
  file: AgentMemoryFile;
  onSaved(files: ReadonlyArray<AgentMemoryFile>): void;
}) {
  const [content, setContent] = useState(file.content ?? "");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function submit() {
    if (content.length > agentMemoryFileLimit) {
      setProblem(`A memory file holds at most ${agentMemoryFileLimit / 1024} KB.`);

      return;
    }

    setPending(true);
    setProblem(undefined);

    try {
      onSaved(await desktop.saveAgentMemory(agent.id, file.name, content));
      toast.success("Memory saved");
    } catch (failure) {
      setProblem(userMessage(failure));
      setPending(false);
    }
  }

  return (
    <MemoryFormView
      name={file.name}
      content={content}
      pending={pending}
      problem={problem}
      onContentChange={setContent}
      onSubmit={() => void submit()}
    />
  );
}
