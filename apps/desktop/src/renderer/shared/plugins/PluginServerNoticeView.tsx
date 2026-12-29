import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { IconWarning } from "@pixilui/icons/react/warning";

export function PluginServerNoticeView({
  pluginName,
  serverName,
  problem,
  onCheck,
}: {
  pluginName: string;
  serverName: string;
  problem: string;
  onCheck(): void;
}) {
  return (
    <div className="shrink-0 p-3">
      <Alert role="status">
        <IconWarning aria-hidden="true" />
        <AlertTitle>
          {pluginName} isn’t available on {serverName}
        </AlertTitle>
        <AlertDescription>
          <p>{problem} What needs that server won’t work until this is fixed.</p>
          <Button type="button" variant="outline" size="sm" onClick={onCheck}>
            Check again
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  );
}
