import { type AgentMemoryFile, agentMemoryFileLimit, type Bot } from "@chef/domain";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@chef/ui/components/dialog";
import { Field, FieldError, FieldLabel } from "@chef/ui/components/field";
import { Skeleton } from "@chef/ui/components/skeleton";
import { Spinner } from "@chef/ui/components/spinner";
import { Textarea } from "@chef/ui/components/textarea";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconDelete } from "@pixilui/icons/react/delete";
import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { desktop, userMessage } from "../../../shared/api";
import { SettingsRow, SettingsSection, SettingsCard } from "./SettingsLayout";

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
    <SettingsSection
      title="Memory"
      description={`Facts ${agent.name} saved from your conversations, one file each. Chef gives ${agent.name} their names in its chat and in the missions it owns.`}
      action={
        load.status === "ready" ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => void refresh()}>
            Refresh
          </Button>
        ) : undefined
      }
    >
      {load.status === "loading" ? (
        <SettingsCard aria-busy="true" aria-label="Loading memory" className="p-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-3 h-4 w-56" />
        </SettingsCard>
      ) : load.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn’t load memory</AlertTitle>
          <AlertDescription>{load.message}</AlertDescription>
          <AlertAction>
            <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>
              Try again
            </Button>
          </AlertAction>
        </Alert>
      ) : load.files.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No memory yet. When you tell {agent.name} something worth remembering in its chat, it
          saves it here.
        </p>
      ) : (
        <SettingsCard render={<ul aria-label={`${agent.name}’s memory`} />}>
          {load.files.map((file) => (
            <li key={file.name}>
              <SettingsRow
                icon={<IconAiBrain />}
                title={headline(file.content) ?? file.name}
                description={`${file.name} · ${updated.format(new Date(file.updatedAt))}`}
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={file.content === null}
                  aria-label={`Edit ${file.name}`}
                  onClick={() => setEditing(file)}
                >
                  Edit
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${file.name}`}
                  onClick={() => setDeleting(file)}
                >
                  <IconDelete aria-hidden="true" />
                </Button>
              </SettingsRow>
            </li>
          ))}
        </SettingsCard>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-full overflow-y-auto sm:max-w-xl">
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
        </DialogContent>
      </Dialog>
      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <IconDelete />
            </AlertDialogMedia>
            <AlertDialogTitle>Delete this memory?</AlertDialogTitle>
            <AlertDialogDescription>
              {agent.name} forgets{" "}
              {deleting ? `“${headline(deleting.content) ?? deleting.name}”` : "it"}. You can’t undo
              this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => deleting && remove(deleting)}
            >
              Delete memory
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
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
  const id = useId();
  const [content, setContent] = useState(file.content ?? "");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending) return;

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
    <form noValidate onSubmit={(event) => void submit(event)} className="space-y-4">
      <DialogHeader>
        <DialogTitle>Edit memory</DialogTitle>
        <DialogDescription>{file.name}</DialogDescription>
      </DialogHeader>
      <Field data-invalid={problem ? true : undefined}>
        <FieldLabel htmlFor={`${id}-content`}>Content</FieldLabel>
        <Textarea
          id={`${id}-content`}
          value={content}
          rows={10}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => setContent(event.target.value)}
        />
        {problem && <FieldError>{problem}</FieldError>}
      </Field>
      <DialogFooter>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
