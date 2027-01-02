import { Button } from "@chef/ui/components/button";
import type { ReactNode, Ref } from "react";

export function CodeViewerView({
  host,
  children,
}: {
  host?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  return (
    <>
      <div
        ref={host}
        className="min-h-0 min-w-0 flex-1 overflow-hidden bg-background font-mono text-foreground"
      />
      {children}
    </>
  );
}

export function EditBarView({
  saving,
  conflict,
  error,
  readOnly,
  onSave,
  onDiscard,
}: {
  saving: boolean;
  conflict: "changed" | "deleted" | null;
  error?: string;
  readOnly: boolean;
  onSave(): void;
  onDiscard(): void;
}) {
  const message = error
    ? error
    : conflict === "changed"
      ? "This file changed on disk since you started editing."
      : conflict === "deleted"
        ? "This file was deleted on disk."
        : readOnly
          ? "Unsaved changes. Unarchive this mission to save them."
          : "Unsaved changes";

  return (
    <div className="flex min-h-11 shrink-0 items-center gap-2 border-t pr-2 pl-4">
      <p
        role={error || conflict ? "alert" : "status"}
        className={`min-w-0 flex-1 text-caption ${error ? "text-destructive" : "text-muted-foreground"}`}
      >
        {message}
      </p>
      <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onDiscard}>
        Discard changes
      </Button>
      {!readOnly && (
        <Button type="button" size="sm" disabled={saving} onClick={onSave}>
          {saving
            ? "Saving…"
            : conflict === "changed"
              ? "Overwrite"
              : conflict === "deleted"
                ? "Save anyway"
                : "Save"}
        </Button>
      )}
    </div>
  );
}
