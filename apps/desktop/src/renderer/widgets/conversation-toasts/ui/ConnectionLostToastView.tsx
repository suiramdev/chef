import { Button } from "@chef/ui/components/button";
import { ComposerToast } from "@chef/ui/components/composer";
import { Speck } from "@chef/ui/components/speck";
import { IconWarning } from "@pixilui/icons/react/warning";

export function ConnectionLostToastView({
  resuming,
  message,
  error,
  disabled,
  sending,
  onContinue,
}: {
  resuming: boolean;
  message: string | null;
  error: string | undefined;
  disabled: boolean;
  sending: boolean;
  onContinue(): void;
}) {
  if (resuming)
    return (
      <ComposerToast
        icon={<Speck state="busy" className="size-4" />}
        title="Reconnecting to the model provider…"
      />
    );

  return (
    <ComposerToast
      icon={<IconWarning />}
      title="The connection to the model provider was lost"
      action={
        <Button type="button" size="sm" loading={sending} disabled={disabled} onClick={onContinue}>
          Continue
        </Button>
      }
    >
      {message && (
        <p className="line-clamp-3 pl-6 text-caption break-words text-muted-foreground">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="pl-6 text-caption text-destructive">
          {error}
        </p>
      )}
    </ComposerToast>
  );
}
