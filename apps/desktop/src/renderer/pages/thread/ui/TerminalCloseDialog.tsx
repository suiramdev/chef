import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@chef/ui/components/alert-dialog";
import { Button } from "@chef/ui/components/button";
import { useEffect, useState } from "react";

import { userMessage } from "../../../shared/api";

export function TerminalCloseDialog({
  open,
  onOpenChange,
  onKeepRunning,
  onStop,
  stopping,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  onKeepRunning?: () => void;
  onStop(): void | Promise<void>;
  stopping: boolean;
}) {
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (open) setError(undefined);
  }, [open]);

  async function stop() {
    setError(undefined);

    try {
      await onStop();
    } catch (cause) {
      setError(userMessage(cause));
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => !stopping && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {onKeepRunning ? "Close terminal?" : "Stop terminal?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {onKeepRunning
              ? "The shell is still running. Stop it, or keep it running in the background."
              : "This ends the shell and any process running in it."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            Couldn't stop the terminal. {error}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={stopping}>Cancel</AlertDialogCancel>
          {onKeepRunning ? (
            <Button variant="outline" disabled={stopping} onClick={onKeepRunning}>
              Keep running
            </Button>
          ) : null}
          <AlertDialogAction variant="destructive" disabled={stopping} onClick={() => void stop()}>
            {stopping ? "Stopping…" : "Stop terminal"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
