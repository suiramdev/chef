import { forgeItemId } from "@chef/client-runtime/forge-item-id";
import type { ForgeItem } from "@chef/domain";

import { OwnerIcon } from "../../../features/select-owner";
import { useItemMissions, workingLabel } from "../model/use-item-missions";
import { fullReference, LabelBadge, stateLabel } from "./item-parts";
import { ItemRowView, MissionSignalView } from "./ItemRowView";

const shownLabels = 3;

function MissionSignal({ missionIds }: Pick<ForgeItem, "missionIds">) {
  const missions = useItemMissions()(missionIds).filter(
    ({ mission }) => mission.archivedAt === null,
  );

  const shown = missions.find((entry) => entry.working) ?? missions[0];

  if (!shown) return null;

  return (
    <MissionSignalView
      count={missions.length}
      working={shown.working ? workingLabel(shown) : undefined}
      agentIcon={shown.owner && <OwnerIcon owner={shown.owner} className="size-4" />}
    />
  );
}

export function ItemRow({
  item,
  now,
  focusable,
  onOpen,
}: {
  item: ForgeItem;
  now: number;
  focusable: boolean;
  onOpen(): void;
}) {
  return (
    <ItemRowView
      itemId={forgeItemId(item)}
      title={item.title}
      stateLabel={stateLabel(item)}
      kind={item.kind}
      state={item.state}
      draft={item.draft}
      provider={item.provider}
      reference={fullReference(item)}
      created={item.createdAt}
      author={item.author && !item.relations.includes("authored") ? item.author : undefined}
      labels={item.labels.slice(0, shownLabels).map((label) => (
        <LabelBadge key={label.name} name={label.name} color={label.color} />
      ))}
      moreLabels={item.labels.length - shownLabels}
      mission={<MissionSignal missionIds={item.missionIds} />}
      review={item.review}
      checks={item.checks}
      conflicting={item.conflicting}
      comments={item.comments}
      updated={item.updatedAt}
      now={now}
      focusable={focusable}
      onOpen={onOpen}
    />
  );
}
