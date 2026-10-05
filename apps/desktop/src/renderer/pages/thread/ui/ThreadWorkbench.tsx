import type {
  DiffSession,
  Project,
  Session,
  TerminalSession,
  Thread,
  ThreadLayout,
} from "@chef/domain";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@chef/ui/components/resizable";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop } from "../../../shared/api";
import { ThreadChanges } from "./ThreadChanges";
import { ThreadTerminals } from "./ThreadTerminal";

const panels = ["terminal", "changes"] as const satisfies ReadonlyArray<ThreadLayout["panel"]>;

/**
 * A Thread's view above its Session panels. The terminal and Changes tabs stay mounted once shown,
 * so switching tabs or resizing only hides a view: the shell keeps running in the daemon either
 * way. The tab, the split and the workspace both tabs show are the Thread's durable layout,
 * written back to the daemon.
 */
export function ThreadWorkbench({
  thread,
  project,
  sessions,
  children,
}: {
  thread: Thread;
  project: Project;
  sessions: ReadonlyArray<Session>;
  children: ReactNode;
}) {
  const id = useId();
  const [layout, setLayout] = useState(thread.layout);
  // The latest layout and the pending save: each change merges into the newest layout, and saves
  // reach the daemon in order, so a quick resize then tab switch never writes back a stale field.
  const latest = useRef(thread.layout);
  const saving = useRef(Promise.resolve());
  const [shown, setShown] = useState<ReadonlySet<ThreadLayout["panel"]>>(
    () => new Set([thread.layout.panel]),
  );

  // A single workspace needs no choice; a saved choice counts only while it is still a workspace.
  const repositoryId =
    thread.workspaces.length === 1
      ? thread.workspaces[0]?.repositoryId
      : thread.workspaces.find((workspace) => workspace.repositoryId === layout.repositoryId)
          ?.repositoryId;

  function update(change: Partial<ThreadLayout>) {
    const next = { ...latest.current, ...change };
    latest.current = next;
    setLayout(next);
    saving.current = saving.current.then(() =>
      desktop.request({ type: "set-thread-layout", threadId: thread.id, layout: next }).then(
        () => undefined,
        () => {
          toast.error("Couldn't save this thread's layout.");
        },
      ),
    );
  }

  return (
    <ResizablePanelGroup
      orientation="vertical"
      defaultLayout={{ thread: 100 - layout.size, panels: layout.size }}
      onLayoutChanged={(next, { isUserInteraction, requestedLayout }) => {
        // Only the user's own resize is the Thread's layout; a small window's constraints are not.
        const size = (requestedLayout ?? next).panels;

        if (isUserInteraction && size !== undefined && size !== latest.current.size)
          update({ size: Math.min(85, Math.max(15, size)) });
      }}
      className="min-h-0 flex-1"
    >
      <ResizablePanel id="thread" minSize="15" className="min-h-0">
        {children}
      </ResizablePanel>
      <ResizableHandle withHandle aria-label="Resize thread panels" />
      <ResizablePanel id="panels" minSize="15" maxSize="85" className="min-h-0">
        <div className="p-3">
          <Tabs
            value={layout.panel}
            onValueChange={(value: ThreadLayout["panel"]) => {
              setShown((current) => new Set([...current, value]));
              update({ panel: value });
            }}
          >
            <div className="flex flex-wrap items-center gap-3">
              <TabsList aria-label="Thread panels">
                <TabsTrigger value="terminal">Terminal</TabsTrigger>
                <TabsTrigger value="changes">Changes</TabsTrigger>
              </TabsList>
              {thread.workspaces.length > 1 && (
                <div className="flex items-center gap-2">
                  <label htmlFor={`${id}-panel-workspace`} className="text-sm font-medium">
                    Panel workspace
                  </label>
                  <Select
                    value={repositoryId ?? null}
                    onValueChange={(value: string | null) => update({ repositoryId: value })}
                    items={thread.workspaces.map((workspace) => ({
                      value: workspace.repositoryId,
                      label:
                        project.repositories.find(
                          (repository) => repository.id === workspace.repositoryId,
                        )?.name ?? workspace.repositoryId,
                    }))}
                  >
                    <SelectTrigger id={`${id}-panel-workspace`}>
                      <SelectValue placeholder="Choose a workspace" />
                    </SelectTrigger>
                    <SelectContent>
                      {thread.workspaces.map((workspace) => (
                        <SelectItem key={workspace.repositoryId} value={workspace.repositoryId}>
                          {project.repositories.find(
                            (repository) => repository.id === workspace.repositoryId,
                          )?.name ?? workspace.repositoryId}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            {panels.map((panel) => (
              <TabsContent key={panel} value={panel} keepMounted className="min-w-0">
                {shown.has(panel) &&
                  (panel === "terminal" ? (
                    <ThreadTerminals
                      thread={thread}
                      repositoryId={repositoryId}
                      sessions={sessions.filter(
                        (session): session is TerminalSession => session.kind === "terminal",
                      )}
                    />
                  ) : (
                    <ThreadChanges
                      thread={thread}
                      repositoryId={repositoryId}
                      sessions={sessions.filter(
                        (session): session is DiffSession => session.kind === "diff",
                      )}
                    />
                  ))}
              </TabsContent>
            ))}
          </Tabs>
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
