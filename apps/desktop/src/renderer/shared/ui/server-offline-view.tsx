import { Alert, AlertAction, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";

const titles = {
  connecting: (name: string) => `Connecting to ${name}…`,
  refused: (name: string) => `Chef can't use ${name}`,
  offline: (name: string) => `${name} is offline`,
};

export function ServerOfflineView({
  name,
  state,
  description,
  retrying,
  onRetry,
}: {
  name: string;
  state: keyof typeof titles;
  description: string;
  retrying: boolean;
  onRetry(): void;
}) {
  return (
    <Alert role="status" className="mb-2">
      <AlertTitle>{titles[state](name)}</AlertTitle>
      <AlertDescription>{description}</AlertDescription>
      <AlertAction>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={retrying || state === "connecting"}
          onClick={onRetry}
        >
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
