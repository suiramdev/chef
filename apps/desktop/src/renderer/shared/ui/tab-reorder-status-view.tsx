export function TabReorderStatusView({
  instructionsId,
  announcement,
  label,
}: {
  instructionsId: string;
  announcement: string;
  label: string;
}) {
  return (
    <>
      <p id={instructionsId} className="sr-only">
        Drag to reorder, or press Alt+Shift+Left or Right to move this tab.
      </p>
      <p role="status" aria-label={label} className="sr-only">
        {announcement}
      </p>
    </>
  );
}
