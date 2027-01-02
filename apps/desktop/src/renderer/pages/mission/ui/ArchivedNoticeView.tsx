import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { WithTooltip } from "@chef/ui/components/tooltip";
import { useId } from "react";

export function ArchivedNoticeView({
  active,
  stopping,
  stopReason,
  unarchiveDisabled,
  onUnarchive,
  onStop,
}: {
  active: boolean;
  stopping: boolean;
  stopReason?: string;
  unarchiveDisabled: boolean;
  onUnarchive(): void;
  onStop(): void;
}) {
  const stopReasonId = useId();
  const stop = (
    <Button
      type="button"
      size="sm"
      variant="outline"
      aria-busy={stopping}
      aria-describedby={stopReason === undefined ? undefined : stopReasonId}
      disabled={stopReason !== undefined}
      onClick={onStop}
    >
      Stop agent
    </Button>
  );

  return (
    <Alert role="note">
      <AlertTitle>This mission is archived</AlertTitle>
      <AlertDescription>
        It's read-only. Unarchive it to message the agent or change its files.
        {active && " The agent is still working on its last message."}
      </AlertDescription>
      <AlertAction>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={unarchiveDisabled}
          onClick={onUnarchive}
        >
          Unarchive
        </Button>
        {active &&
          (stopReason === undefined ? (
            stop
          ) : (
            <WithTooltip label={stopReason}>
              <span className="inline-flex">
                {stop}
                <span id={stopReasonId} className="sr-only">
                  {stopReason}
                </span>
              </span>
            </WithTooltip>
          ))}
      </AlertAction>
    </Alert>
  );
}
