import type { Mission, Project } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@chef/ui/components/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@chef/ui/components/popover";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAgent } from "@pixilui/icons/react/agent";
import { IconAiBrain } from "@pixilui/icons/react/ai-brain";
import { IconDollar } from "@pixilui/icons/react/dollar";
import { IconElapsed } from "@pixilui/icons/react/elapsed";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconMore } from "@pixilui/icons/react/more";
import { IconReceipt } from "@pixilui/icons/react/receipt";
import { IconServer } from "@pixilui/icons/react/server";
import { IconSidebarRight } from "@pixilui/icons/react/sidebar-right";
import { IconTokens } from "@pixilui/icons/react/tokens";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { autoEffortLabel, effortLabels } from "../../../entities/agent-model";
import { useAccountModels } from "../../../features/select-model";
import { missionOwner, OwnerIcon } from "../../../features/select-owner";
import { useDesktopState } from "../../../shared/api";
import {
  formatCompactRelativeTime,
  formatFullDate,
  useMinuteClock,
} from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import { DetailRow } from "../../../shared/ui/detail-row";
import { MissionDropdownMenuItems, useMissionMenu } from "../../../widgets/mission-actions";
import { useMissionUsageTotal, type MissionThreadUsage } from "../model/mission-thread-usage";
import { missionRunSettings } from "../model/run-settings";
import { MissionReceiptDialog } from "./MissionReceiptDialog";
import { MissionCostButton, missionTokens, MissionUsageDetails } from "./MissionUsage";
import { MissionWorkspaces } from "./MissionWorkspaces";

export function MissionHeader({
  mission,
  project,
  usage,
  sidebarId,
  sidebarOpen,
  onSidebarOpenChange,
}: {
  mission: Mission;
  project: Project | null;
  usage: MissionThreadUsage;
  sidebarId: string;
  sidebarOpen: boolean;
  onSidebarOpenChange(open: boolean): void;
}) {
  const { server } = useDesktopState();
  const [open, setOpen] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const menu = useMissionMenu(mission, () => setOpen(false));

  return (
    <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-1 border-b px-2">
      <Popover open={open} onOpenChange={setOpen}>
        <h1 className="flex min-w-0">
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-w-0 shrink"
                title={mission.name}
              />
            }
          >
            <span className="truncate font-medium text-foreground">{mission.name}</span>
          </PopoverTrigger>
        </h1>
        <PopoverContent
          align="start"
          className="max-h-(--available-height) w-84 max-w-(--available-width)"
        >
          <MissionDetails
            mission={mission}
            project={project}
            usage={usage}
            menu={menu}
            onViewReceipt={() => {
              setOpen(false);
              setReceipt(true);
            }}
          />
        </PopoverContent>
      </Popover>
      {mission.number !== undefined && (
        <span className="shrink-0 font-mono text-xs text-muted-foreground">M-{mission.number}</span>
      )}
      {server && (
        <span
          title={`This mission runs on ${server.name}`}
          className="flex min-w-0 items-center gap-1 px-1 text-xs text-muted-foreground"
        >
          <IconServer aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{server.name}</span>
        </span>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="ml-auto"
              aria-label="Mission sidebar"
              aria-expanded={sidebarOpen}
              aria-controls={sidebarOpen ? sidebarId : undefined}
              onClick={() => onSidebarOpenChange(!sidebarOpen)}
            />
          }
        >
          <IconSidebarRight aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>{sidebarOpen ? "Hide sidebar" : "Show sidebar"}</TooltipContent>
      </Tooltip>
      {menu.dialogs}
      <MissionReceiptDialog
        mission={mission}
        usage={usage}
        open={receipt}
        onOpenChange={setReceipt}
      />
    </header>
  );
}

function MissionDetails({
  mission,
  project,
  usage,
  menu,
  onViewReceipt,
}: {
  mission: Mission;
  project: Project | null;
  usage: MissionThreadUsage;
  menu: ReturnType<typeof useMissionMenu>;
  onViewReceipt(): void;
}) {
  const catalog = useAccountModels(mission.agentAccountId);
  const total = useMissionUsageTotal(usage);
  const [page, setPage] = useState<"details" | "usage">("details");
  const cost = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const tokens = missionTokens(total.usage);

  useEffect(() => {
    if (page === "details" && returning.current) cost.current?.focus();
    returning.current = page === "usage";
  }, [page]);

  if (page === "usage")
    return (
      <ScrollArea className="-m-3 flex min-h-0 flex-col">
        <MissionUsageDetails
          usage={total.usage}
          modelNames={new Map(catalog.all.map((model) => [model.id, model.name]))}
          loading={total.loading}
          error={total.error}
          onBack={() => setPage("details")}
        />
      </ScrollArea>
    );

  return (
    <ScrollArea
      className="-m-3 flex min-h-0 flex-col"
      viewportProps={{ role: "region", "aria-label": "Mission details" }}
    >
      <div className="flex flex-col gap-2 p-3">
        <div className="flex items-start gap-2">
          <PopoverTitle className="my-1 min-w-0 flex-1 wrap-anywhere">{mission.name}</PopoverTitle>
          {mission.archivedAt === null && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="More actions" />
                }
              >
                <IconMore aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {mission.harnessId && (
                  <>
                    <DropdownMenuItem onClick={onViewReceipt}>
                      <IconReceipt aria-hidden="true" />
                      View receipt
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <MissionDropdownMenuItems mission={mission} menu={menu} />
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <dl>
          <OwnerRow mission={mission} />
          <ModelRow mission={mission} />
          <ParentRow mission={mission} />
          <CreatedRow mission={mission} />
          {mission.harnessId && (
            <DetailRow Icon={IconDollar} label="Cost">
              <MissionCostButton ref={cost} {...total} onClick={() => setPage("usage")} />
            </DetailRow>
          )}
          {tokens !== null && (
            <DetailRow Icon={IconTokens} label="Tokens">
              {tokens}
            </DetailRow>
          )}
        </dl>
        {mission.workspaces.length > 0 && (
          <>
            <Separator />
            <MissionWorkspaces mission={mission} project={project} />
          </>
        )}
      </div>
    </ScrollArea>
  );
}

function OwnerRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const owner = view.status === "ready" ? missionOwner(mission, view.snapshot.bots) : undefined;

  if (!owner) return null;

  return (
    <DetailRow Icon={IconAgent} label="Owner">
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Owner: ${owner.name}`}
        title={`Open ${owner.name}'s chat`}
        className="-mr-3 min-w-0 shrink"
        render={<Link to="/agents/$agentId" params={{ agentId: owner.id }} />}
      >
        <OwnerIcon owner={owner} className="size-4" />
        <span className="truncate text-foreground">{owner.name}</span>
      </Button>
    </DetailRow>
  );
}

function ModelRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const loadAccountModels = useEnvironmentStore((state) => state.loadAccountModels);
  const catalog = useAccountModels(mission.agentAccountId);

  useEffect(() => {
    if (mission.agentAccountId) loadAccountModels(mission.agentAccountId);
  }, [mission.agentAccountId, loadAccountModels]);

  if (view.status !== "ready" || !mission.agentAccountId) return null;

  const owner = missionOwner(mission, view.snapshot.bots);
  const { model, effort } = missionRunSettings(mission, owner, catalog.default);
  const entry = catalog.all.find((item) => item.id === model);
  const name = entry?.name ?? model ?? "Default model";
  const noEffort = catalog.loaded && entry !== undefined && entry.effortLevels.length === 0;
  const level =
    noEffort || effort === null ? null : effort === "auto" ? autoEffortLabel : effortLabels[effort];

  return (
    <DetailRow Icon={IconAiBrain} label="Model">
      <span className="truncate" title={name}>
        {name}
      </span>
      {!noEffort && <span className="shrink-0">· {level ?? "Default"}</span>}
    </DetailRow>
  );
}

function ParentRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const parent =
    mission.parentMissionId === null || view.status !== "ready"
      ? undefined
      : view.snapshot.missions.find((item) => item.id === mission.parentMissionId);

  if (!parent) return null;

  return (
    <DetailRow Icon={IconGitFork} label="Started by">
      <Link
        to="/missions/$missionId"
        params={{ missionId: parent.id }}
        title={parent.name}
        className="truncate rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-1 focus-visible:ring-ring"
      >
        {parent.name}
      </Link>
    </DetailRow>
  );
}

function CreatedRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const now = useMinuteClock();
  const createdAt =
    view.status === "ready"
      ? view.snapshot.threads.find((thread) => thread.id === mission.id)?.createdAt
      : undefined;

  if (!createdAt) return null;
  const elapsed = formatCompactRelativeTime(createdAt, now);

  return (
    <DetailRow Icon={IconElapsed} label="Created">
      <time dateTime={createdAt} title={formatFullDate(createdAt)}>
        {elapsed === "now" ? "Just now" : `${elapsed} ago`}
      </time>
    </DetailRow>
  );
}
