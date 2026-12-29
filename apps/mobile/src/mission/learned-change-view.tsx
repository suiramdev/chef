import type { ReactNode } from "react";

import { Button } from "../ui/controls";
import { Loading, Problem } from "../ui/feedback";
import { Note } from "../ui/list";
import { Sheet } from "../ui/sheet";

export function LearnedChangeView({
  open,
  title = "What the agent learned",
  note,
  error,
  busy,
  onUndo,
  onRetry,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title?: string;
  readonly note?: string;
  readonly error?: string | null;
  readonly busy?: boolean;
  readonly onUndo?: () => void;
  readonly onRetry: () => void;
  readonly onClose: () => void;
  readonly children?: ReactNode;
}) {
  return (
    <Sheet
      open={open}
      title={title}
      onClose={onClose}
      footer={
        onUndo ? (
          <Button label="Undo" icon="undo" tone="secondary" busy={busy} onPress={onUndo} />
        ) : undefined
      }
    >
      {children ? (
        <>
          {children}
          <Note>{note}</Note>
        </>
      ) : error ? (
        <Problem message={error} onRetry={onRetry} />
      ) : (
        <Loading label="Loading the change" />
      )}
    </Sheet>
  );
}
