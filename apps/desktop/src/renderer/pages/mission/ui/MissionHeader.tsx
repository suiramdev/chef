import { IconChatBubble7 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChatBubble7";
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall";
import { IconDotGrid1x3Horizontal } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid1x3Horizontal";
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1";
import { IconPencil } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPencil";
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium";
import {
  isThreadUnread,
  type Mission,
  type MissionActivity,
  type Project,
  type Thread,
} from "@chef/domain";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@chef/ui/components/breadcrumb";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@chef/ui/components/popover";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { missionStatus, MissionStatusIcon } from "../../../entities/mission";
import { ProjectIcon } from "../../../entities/project";
import { desktop, useDesktopState } from "../../../shared/api";
import { RenameDialog } from "../../../shared/ui/rename-dialog";
import { WorkStatus } from "./AgentTraces";

export type Conversation = Pick<Thread, "id" | "lastActivityAt" | "lastReadAt"> & {
  name: string;
  status: MissionActivity["status"] | undefined;
};

// SAFETY: an unnamed thread is numbered in creation order, so its name stays put as others are added.
export function missionConversations(
  mission: Mission,
  threads: ReadonlyArray<Thread>,
  activity: ReadonlyArray<MissionActivity>,
): Conversation[] {
  const owned = threads.filter((thread) => thread.missionId === mission.id);
  const listed =
    owned.length > 0
      ? owned
      : [
          {
            id: mission.id,
            name: null,
            lastActivityAt: mission.lastActivityAt,
            lastReadAt: mission.lastReadAt,
          },
        ];

  return listed.map((thread, index) => ({
    id: thread.id,
    name: thread.name ?? `Conversation ${index + 1}`,
    lastActivityAt: thread.lastActivityAt,
    lastReadAt: thread.lastReadAt,
    status: activity.find((entry) => entry.threadId === thread.id)?.status,
  }));
}

// SAFETY: the header is one line on every mission screen: project, mission and the conversation shown, which is also the menu to switch conversations or start one. Branch, workspaces and cost sit behind "⋯".
export function MissionHeader({
  mission,
  project,
  active,
  conversations,
  conversationId,
  onConversationChange,
  details,
}: {
  mission: Mission;
  project: Project | null;
  active: boolean;
  conversations: ReadonlyArray<Conversation>;
  conversationId: string | null;
  onConversationChange(threadId: string): void;
  details: ReactNode;
}) {
  const status = missionStatus(active);

  return (
    <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b px-4">
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem className="min-w-0 shrink">
            {project ? (
              <Link
                to="/settings/projects/$projectId"
                params={{ projectId: project.id }}
                className="flex min-w-0 items-center gap-1.5 hover:text-foreground"
              >
                <ProjectIcon project={project}>
                  <IconFolder1 aria-hidden="true" className="size-4 shrink-0" />
                </ProjectIcon>
                <span className="truncate">{project.name}</span>
              </Link>
            ) : (
              <span className="truncate">No project</span>
            )}
          </BreadcrumbItem>
          <BreadcrumbSeparator>/</BreadcrumbSeparator>
          <BreadcrumbItem className="min-w-0 shrink">
            <span className="sr-only">{status}: </span>
            <MissionStatusIcon status={status} />
            <h1 className="truncate font-semibold text-foreground" title={mission.name}>
              {mission.name}
            </h1>
          </BreadcrumbItem>
          {conversationId && (
            <>
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem className="min-w-0 shrink">
                <ConversationPicker
                  missionId={mission.id}
                  conversations={conversations}
                  conversationId={conversationId}
                  onConversationChange={onConversationChange}
                />
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
      <Popover>
        <PopoverTrigger
          render={
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Mission details" />
          }
        >
          <IconDotGrid1x3Horizontal aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="max-h-(--available-height) w-96 max-w-(--available-width)"
        >
          <ScrollArea
            className="flex min-h-0 flex-col"
            viewportProps={{ role: "region", "aria-label": "Mission details" }}
          >
            <div className="space-y-4 p-1">
              <PopoverHeader>
                <PopoverTitle>Mission details</PopoverTitle>
              </PopoverHeader>
              <MissionParent mission={mission} />
              {details}
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>
    </header>
  );
}

function MissionParent({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const parent =
    mission.parentMissionId === null || view.status !== "ready"
      ? undefined
      : view.snapshot.missions.find((item) => item.id === mission.parentMissionId);

  if (!parent) return null;

  return (
    <p className="text-xs text-muted-foreground">
      Started by{" "}
      <Link
        to="/missions/$missionId"
        params={{ missionId: parent.id }}
        className="text-foreground underline-offset-4 hover:underline"
      >
        {parent.name}
      </Link>
    </p>
  );
}

function ConversationPicker({
  missionId,
  conversations,
  conversationId,
  onConversationChange,
}: {
  missionId: string;
  conversations: ReadonlyArray<Conversation>;
  conversationId: string;
  onConversationChange(threadId: string): void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const current = conversations.find((conversation) => conversation.id === conversationId);
  const name = current?.name ?? "Conversation";

  async function create() {
    if (creating) return;
    setCreating(true);
    setCreateError(undefined);

    try {
      onConversationChange(await desktop.createThread(missionId));
    } catch {
      setCreateError("Couldn't start a new conversation. Try again.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Conversation: ${name}`}
              className="-ms-1.5 min-w-0"
            />
          }
        >
          <IconChatBubble7 aria-hidden="true" data-icon="inline-start" />
          <span className="truncate">{name}</span>
          <IconChevronDownSmall aria-hidden="true" data-icon="inline-end" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Conversations</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={conversationId}
              onValueChange={(next: string) => onConversationChange(next)}
            >
              {conversations.map((conversation) => {
                const unread = conversation.id !== conversationId && isThreadUnread(conversation);

                return (
                  <DropdownMenuRadioItem key={conversation.id} value={conversation.id} closeOnClick>
                    <span className="min-w-0 flex-1 truncate">{conversation.name}</span>
                    {conversation.status && (
                      <WorkStatus
                        status={
                          conversation.status === "awaiting-approval"
                            ? "awaiting-approval"
                            : "running"
                        }
                      />
                    )}
                    {unread && (
                      <span
                        role="img"
                        aria-label="Unread"
                        className="size-1.5 shrink-0 rounded-full bg-primary"
                      />
                    )}
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={creating} onClick={() => void create()}>
            <IconPlusMedium aria-hidden="true" />
            New conversation
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setRenaming(true)}>
            <IconPencil aria-hidden="true" />
            Rename conversation
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {createError && (
        <span role="alert" className="text-xs text-destructive">
          {createError}
        </span>
      )}
      <RenameDialog
        subject="conversation"
        maxLength={100}
        name={name}
        open={renaming}
        onOpenChange={setRenaming}
        onRename={async (next) => {
          await desktop.request({
            type: "rename-thread",
            missionId,
            threadId: conversationId,
            name: next,
          });
        }}
      />
    </>
  );
}
