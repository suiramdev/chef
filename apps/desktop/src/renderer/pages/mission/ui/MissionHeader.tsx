import { autoEffortLabel, effortLabels } from "@chef/client-runtime/agent-models";
import { missionOwner } from "@chef/client-runtime/mission-owner";
import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { missionRunSettings } from "@chef/client-runtime/run-settings";
import type { Mission, Project } from "@chef/domain";
import { DropdownMenuItem } from "@chef/ui/components/dropdown-menu";
import { useEffect, useRef, useState } from "react";

import { useAccountModels } from "../../../features/select-model";
import { OwnerIcon } from "../../../features/select-owner";
import { useDesktopState } from "../../../shared/api";
import { useMinuteClock } from "../../../shared/lib/relative-time";
import { useEnvironmentStore } from "../../../shared/model";
import {
  MissionBadgeEntries,
  PluginMissionMenuItems,
  PluginPartIcon,
  pressPluginButton,
  useHasPluginMenuItems,
  usePluginHost,
  usePluginMission,
} from "../../../shared/plugins";
import { DetailRow } from "../../../shared/ui/detail-row";
import { MissionDropdownMenuItems, useMissionMenu } from "../../../widgets/mission-actions";
import { useMissionUsageTotal, type MissionThreadUsage } from "../model/mission-thread-usage";
import {
  CostRowView,
  CreatedRowView,
  HeaderButtonView,
  MissionDetailsView,
  MissionHeaderView,
  MissionPanelView,
  ModelRowView,
  OwnerRowView,
  ParentRowView,
  ReceiptMenuItemView,
  TokensRowView,
} from "./MissionHeaderView";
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
  const shown = usePluginMission(mission);
  const buttons = usePluginHost((state) => state.additions.buttons["mission-header"]);

  return (
    <MissionHeaderView
      name={mission.name}
      number={mission.number}
      serverName={server?.name}
      open={open}
      onOpenChange={setOpen}
      details={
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
      }
      buttons={buttons.map((button) => (
        <HeaderButtonView
          key={button.key}
          label={button.label}
          onClick={() => pressPluginButton(button, { mission: shown })}
        >
          <PluginPartIcon part={button} />
        </HeaderButtonView>
      ))}
      dialogs={
        <>
          {menu.dialogs}
          <MissionReceiptDialog
            mission={mission}
            usage={usage}
            open={receipt}
            onOpenChange={setReceipt}
          />
        </>
      }
      sidebarId={sidebarId}
      sidebarOpen={sidebarOpen}
      onSidebarOpenChange={onSidebarOpenChange}
    />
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
  const extended = useHasPluginMenuItems("mission-menu");

  useEffect(() => {
    if (page === "details" && returning.current) cost.current?.focus();
    returning.current = page === "usage";
  }, [page]);

  if (page === "usage")
    return (
      <MissionPanelView>
        <MissionUsageDetails
          usage={total.usage}
          modelNames={new Map(catalog.all.map((model) => [model.id, model.name]))}
          loading={total.loading}
          error={total.error}
          onBack={() => setPage("details")}
        />
      </MissionPanelView>
    );

  return (
    <MissionPanelView label="Mission details">
      <MissionDetailsView
        name={mission.name}
        menu={
          mission.archivedAt === null ? (
            <>
              {mission.harnessId && <ReceiptMenuItemView onSelect={onViewReceipt} />}
              <MissionDropdownMenuItems mission={mission} menu={menu} />
            </>
          ) : extended ? (
            <PluginMissionMenuItems
              mission={mission}
              Item={DropdownMenuItem}
              onPress={menu.leave}
            />
          ) : undefined
        }
        workspaces={
          mission.workspaces.length > 0 ? (
            <MissionWorkspaces mission={mission} project={project} />
          ) : undefined
        }
      >
        <OwnerRow mission={mission} />
        <ModelRow mission={mission} />
        <ParentRow mission={mission} />
        <CreatedRow mission={mission} />
        <MissionBadgeEntries mission={mission}>
          {({ label, icon }, { title }) => (
            <DetailRow Icon={icon} label={title}>
              {label}
            </DetailRow>
          )}
        </MissionBadgeEntries>
        {mission.harnessId && (
          <CostRowView>
            <MissionCostButton ref={cost} {...total} onClick={() => setPage("usage")} />
          </CostRowView>
        )}
        {tokens !== null && <TokensRowView tokens={tokens} />}
      </MissionDetailsView>
    </MissionPanelView>
  );
}

function OwnerRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const owner = view.status === "ready" ? missionOwner(mission, view.snapshot.bots) : undefined;

  if (!owner) return null;

  return (
    <OwnerRowView
      agentId={owner.id}
      name={owner.name}
      icon={<OwnerIcon owner={owner} className="size-4" />}
    />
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

  return <ModelRowView name={name} effort={noEffort ? undefined : (level ?? "Default")} />;
}

function ParentRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const parent =
    mission.parentMissionId === null || view.status !== "ready"
      ? undefined
      : view.snapshot.missions.find((item) => item.id === mission.parentMissionId);

  if (!parent) return null;

  return <ParentRowView missionId={parent.id} name={parent.name} />;
}

function CreatedRow({ mission }: { mission: Mission }) {
  const { view } = useDesktopState();
  const now = useMinuteClock();
  const createdAt =
    view.status === "ready"
      ? view.snapshot.threads.find((thread) => thread.id === mission.id)?.createdAt
      : undefined;

  if (!createdAt) return null;

  return (
    <CreatedRowView createdAt={createdAt} elapsed={formatCompactRelativeTime(createdAt, now)} />
  );
}
