export function TabReorderStatus({
  reorder,
  label,
}: {
  reorder: { instructionsId: string; announcement: string };
  label: string;
}) {
  return (
    <>
      <p id={reorder.instructionsId} className="sr-only">
        Drag to reorder, or press Alt+Shift+Left or Right to move this tab.
      </p>
      <p role="status" aria-label={label} className="sr-only">
        {reorder.announcement}
      </p>
    </>
  );
}
