import { Button } from "@chef/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Item, ItemGroup } from "@chef/ui/components/item";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@chef/ui/components/resizable";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { IconAgentTeam } from "@pixilui/icons/react/agent-team";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconBack } from "@pixilui/icons/react/back";
import { IconDisclosure } from "@pixilui/icons/react/disclosure";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconTerminal } from "@pixilui/icons/react/terminal";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, type ComponentType, type ReactNode } from "react";

import { type MissionStatus, MissionStatusIcon } from "../../../entities/mission";

export function MissionSidebarView({
  id,
  shown,
  tabs,
  terminal,
  terminalToggle,
  children,
  onTabChange,
}: {
  id: string;
  shown: string;
  tabs: ReactNode;
  terminal?: ReactNode;
  terminalToggle?: ReactNode;
  children: ReactNode;
  onTabChange(tab: string): void;
}) {
  return (
    <aside
      id={id}
      aria-label="Mission sidebar"
      className="absolute inset-y-0 right-0 z-10 flex w-2/5 max-w-xl min-w-80 shrink-0 flex-col border-l bg-background @2xl:static"
    >
      <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
        <ResizablePanel id="views" minSize="20%" className="flex min-h-0 flex-col">
          <Tabs
            value={shown}
            onValueChange={(value: string) => onTabChange(value)}
            className="min-h-0 min-w-0 flex-1"
          >
            <div className="-mb-2 flex min-h-11 shrink-0 items-center overflow-x-auto border-b px-2">
              <TabsList size="compact" aria-label="Mission views">
                {tabs}
              </TabsList>
            </div>
            {children}
          </Tabs>
        </ResizablePanel>
        {terminal && (
          <>
            <ResizableHandle aria-label="Resize terminal" />
            <ResizablePanel
              id="terminal"
              defaultSize="45%"
              minSize="20%"
              className="flex min-h-0 flex-col"
            >
              {terminal}
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
      {terminalToggle && (
        <div className="flex h-10 shrink-0 items-center border-t px-2">{terminalToggle}</div>
      )}
    </aside>
  );
}

export function MissionTabPanelView({ value, children }: { value: string; children: ReactNode }) {
  return (
    <TabsContent value={value} className="flex min-h-0 min-w-0 flex-col">
      {children}
    </TabsContent>
  );
}

export function CountedTabView({
  value,
  title,
  count,
}: {
  value: string;
  title: string;
  count: number | undefined;
}) {
  return (
    <TabsTrigger value={value} aria-label={count ? `${title}, ${count}` : title}>
      {title}
      {count ? (
        <span className="text-caption text-muted-foreground tabular-nums">{count}</span>
      ) : null}
    </TabsTrigger>
  );
}

export function PluginTabFailureView({ title, pluginName }: { title: string; pluginName: string }) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title} stopped working</EmptyTitle>
        <EmptyDescription>
          The rest of the mission still works. The error is on {pluginName}’s row in Marketplace ›
          Plug-ins.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function PluginTabContentView({ children }: { children: ReactNode }) {
  return <ScrollArea className="min-h-0 flex-1">{children}</ScrollArea>;
}

export function TerminalToggleView({
  open,
  focused,
  onOpenChange,
}: {
  open: boolean;
  focused: boolean;
  onOpenChange(open: boolean): void;
}) {
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focused) button.current?.focus();
  }, [focused]);

  return (
    <Button
      ref={button}
      type="button"
      variant="ghost"
      size="sm"
      aria-expanded={open}
      onClick={() => onOpenChange(!open)}
    >
      <IconTerminal aria-hidden="true" />
      Terminal
      <IconDisclosure aria-hidden="true" className="rotate-180" />
    </Button>
  );
}

function DetailHeader({
  back,
  onBack,
  children,
}: {
  back: string;
  onBack(): void;
  children: ReactNode;
}) {
  return (
    <header className="flex min-h-10 min-w-0 shrink-0 items-center gap-2 border-b px-2">
      <WithTooltip label={`Back to ${back}`}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Back to ${back}`}
          onClick={onBack}
        >
          <IconBack aria-hidden="true" />
        </Button>
      </WithTooltip>
      {children}
    </header>
  );
}

export function DelegationDetailView({
  subagent,
  mission,
  status,
  children,
  onBack,
}: {
  subagent: boolean;
  mission: string;
  status: ReactNode;
  children: ReactNode;
  onBack(): void;
}) {
  return (
    <section
      aria-label={subagent ? "Sub-agent" : "Delegated mission"}
      className="flex min-h-0 flex-1 flex-col"
    >
      <DetailHeader back="Activity" onBack={onBack}>
        <IconAgentTeam aria-hidden="true" className="size-5 shrink-0" />
        <WithTooltip label={mission} side="bottom">
          <h2 className="min-w-0 truncate text-subtitle weight-semibold">{mission}</h2>
        </WithTooltip>
        {status}
      </DetailHeader>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">{children}</div>
      </ScrollArea>
    </section>
  );
}

export function NoActivityView() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>Nothing handed off yet</EmptyTitle>
        <EmptyDescription>
          The missions this one starts and the work its agents delegate show up here.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function ActivityListView({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-5 p-3">{children}</div>
    </ScrollArea>
  );
}

export function ActivitySectionView({
  title,
  count,
  Icon,
  children,
}: {
  title: string;
  count: number;
  Icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Icon aria-hidden className="size-3.5" />
        {title}
        <span className="tabular-nums">{count}</span>
      </h3>
      <ItemGroup>{children}</ItemGroup>
    </section>
  );
}

export function StartedMissionItemView({
  missionId,
  name,
  status,
  badges,
  avatar,
}: {
  missionId: string;
  name: string;
  status: MissionStatus;
  badges?: ReactNode;
  avatar?: ReactNode;
}) {
  return (
    <div role="listitem">
      <Item size="sm" render={<Link to="/missions/$missionId" params={{ missionId }} />}>
        {avatar ?? <IconProgress aria-hidden="true" className="size-4 shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body weight-semibold">{name}</span>
          <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
            <MissionStatusIcon status={status} />
            {status}
          </span>
          {badges}
        </span>
        <IconArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Item>
    </div>
  );
}

export function DelegationItemView({
  noun,
  mission,
  status,
  onOpen,
}: {
  noun: string;
  mission: string;
  status: ReactNode;
  onOpen(): void;
}) {
  return (
    <div role="listitem">
      <Item size="sm" className="text-start" render={<button type="button" onClick={onOpen} />}>
        <IconAgentTeam aria-hidden="true" className="size-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body weight-semibold">{noun}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            <span className="min-w-0 truncate">“{mission}”</span>
            {status}
          </span>
        </span>
        <IconForward aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </Item>
    </div>
  );
}

export function PullRequestDetailView({
  request,
  children,
  onBack,
}: {
  request: string;
  children: ReactNode;
  onBack(): void;
}) {
  return (
    <section aria-label={request} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <DetailHeader back="Changes" onBack={onBack}>
        <h2 className="text-subtitle weight-semibold">{request}</h2>
      </DetailHeader>
      {children}
    </section>
  );
}

export function PullRequestCardsView({ children }: { children: ReactNode }) {
  return <div className="shrink-0 px-3 pt-3 empty:hidden">{children}</div>;
}

export function PullRequestWatchBarView({ children }: { children: ReactNode }) {
  return <div className="shrink-0 border-t px-2 py-1.5">{children}</div>;
}

export function TerminalPanelView({
  focused,
  workspaces,
  children,
  onClose,
}: {
  focused: boolean;
  workspaces?: ReactNode;
  children: ReactNode;
  onClose(): void;
}) {
  return (
    <section aria-label="Terminal panel" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 px-2">
        <TerminalToggleView open focused={focused} onOpenChange={onClose} />
        {workspaces}
      </header>
      {children}
    </section>
  );
}

export function TerminalWorkspaceSelectView({
  value,
  repositoryIds,
  onChoose,
  nameOf,
}: {
  value: string | null;
  repositoryIds: ReadonlyArray<string>;
  onChoose(repositoryId: string | null): void;
  nameOf(repositoryId: string): string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(value: string | null) => onChoose(value)}
      items={repositoryIds.map((repositoryId) => ({
        value: repositoryId,
        label: nameOf(repositoryId),
      }))}
    >
      <SelectTrigger size="sm" aria-label="Workspace for Terminal">
        <SelectValue placeholder="Choose a workspace" />
      </SelectTrigger>
      <SelectContent>
        {repositoryIds.map((repositoryId) => (
          <SelectItem key={repositoryId} value={repositoryId}>
            {nameOf(repositoryId)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function NoTerminalView({ prepared }: { prepared: boolean }) {
  return (
    <p className="p-3 text-body text-muted-foreground">
      {prepared
        ? "Choose a workspace before opening a terminal."
        : "This mission has no prepared workspace. A terminal needs a Repository workspace."}
    </p>
  );
}
