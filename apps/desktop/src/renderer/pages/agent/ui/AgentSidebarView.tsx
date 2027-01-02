import type { AgentAvatarId } from "@chef/domain";
import { Item, ItemGroup } from "@chef/ui/components/item";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { MissionStatusIcon } from "../../../entities/mission";
import { AgentAvatarBadge, type AgentMood } from "../../../shared/ui/agent-avatar";

const agentSidebarTabs = ["missions", "activity", "details"] as const;

export type AgentSidebarTab = (typeof agentSidebarTabs)[number];

const tabTitles: Record<AgentSidebarTab, string> = {
  missions: "Missions",
  activity: "Activity",
  details: "Details",
};

export function AgentMissionRow({
  missionId,
  name,
  project,
  status,
  finished,
  badges,
  badgesId,
  onOpen,
}: {
  missionId: string;
  name: string;
  project: string | undefined;
  status: "In progress" | "Completed";
  finished: string;
  badges?: ReactNode;
  badgesId?: string;
  onOpen?(): void;
}) {
  return (
    <div role="listitem">
      <Item
        size="sm"
        aria-label={name}
        aria-describedby={badgesId}
        render={<Link to="/missions/$missionId" params={{ missionId }} onClick={onOpen} />}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body weight-semibold">{name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            <MissionStatusIcon status={status} />
            <span className="truncate">{project ?? "No project"}</span>
            {status === "Completed" && <span className="shrink-0">· {finished}</span>}
          </span>
          {badges}
        </span>
        <IconArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Item>
    </div>
  );
}

export function MissionGroupView({
  title,
  count,
  children,
}: {
  title: "In progress" | "Completed";
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-caption text-muted-foreground">
        {title}
        <span className="tabular-nums">{count}</span>
      </h3>
      <ItemGroup>{children}</ItemGroup>
    </section>
  );
}

export function AgentMissionsView({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-5 p-3">{children}</div>;
}

export function NoAgentMissions({ name }: { name: string }) {
  return <p className="p-4 text-body text-muted-foreground">{name} doesn’t own a mission yet.</p>;
}

export function AgentSidebarView({
  id,
  name,
  title,
  avatar,
  mood,
  tab,
  onTabChange,
  missions,
  log,
  activity,
  details,
}: {
  id: string;
  name: string;
  title: string;
  avatar: AgentAvatarId;
  mood: AgentMood | undefined;
  tab: AgentSidebarTab;
  onTabChange(tab: AgentSidebarTab): void;
  missions: ReactNode;
  log?: ReactNode;
  activity: ReactNode;
  details: ReactNode;
}) {
  return (
    <aside
      id={id}
      aria-label="Agent sidebar"
      className="absolute inset-y-0 right-0 z-10 flex w-90 shrink-0 flex-col border-l bg-background @2xl:static"
    >
      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = agentSidebarTabs.find((item) => item === value);

          if (next) onTabChange(next);
        }}
        className="min-h-0 flex-1"
      >
        <div className="-mb-2 flex shrink-0 flex-col items-center gap-4 border-b px-3 pt-6 pb-2">
          <AgentAvatarBadge avatar={avatar} mood={mood} large className="size-14" />
          <div className="max-w-full min-w-0 text-center">
            <h2 className="truncate text-title weight-semibold">{name}</h2>
            <p className="truncate text-body text-muted-foreground">{title}</p>
          </div>
          <TabsList size="compact" aria-label={`${name} views`}>
            {agentSidebarTabs.map((value) => (
              <TabsTrigger key={value} value={value}>
                {tabTitles[value]}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="missions" className="flex min-h-0 flex-col">
          <ScrollArea className="min-h-0 flex-1">{missions}</ScrollArea>
        </TabsContent>
        <TabsContent value="activity" className="flex min-h-0 flex-col">
          <ScrollArea className="min-h-0 flex-1">
            {log && <div className="p-3 empty:hidden">{log}</div>}
            {activity}
          </ScrollArea>
        </TabsContent>
        <TabsContent value="details" className="flex min-h-0 flex-col">
          {details}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
