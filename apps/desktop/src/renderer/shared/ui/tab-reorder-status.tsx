import { TabReorderStatusView } from "./tab-reorder-status-view";

export function TabReorderStatus({
  reorder,
  label,
}: {
  reorder: { instructionsId: string; announcement: string };
  label: string;
}) {
  return (
    <TabReorderStatusView
      instructionsId={reorder.instructionsId}
      announcement={reorder.announcement}
      label={label}
    />
  );
}
