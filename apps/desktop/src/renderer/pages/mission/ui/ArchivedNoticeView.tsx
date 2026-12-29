import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";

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
        {active && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-busy={stopping}
            disabled={stopReason !== undefined}
            title={stopReason}
            onClick={onStop}
          >
            Stop agent
          </Button>
        )}
      </AlertAction>
    </Alert>
  );
}
