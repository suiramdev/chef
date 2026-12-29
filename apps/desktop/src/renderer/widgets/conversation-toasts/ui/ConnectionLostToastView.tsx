import { Button } from "@chef/ui/components/button";
import { ComposerToast } from "@chef/ui/components/composer";
import { Spinner } from "@chef/ui/components/spinner";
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
        icon={<Spinner role={undefined} aria-label={undefined} />}
        title="Reconnecting to the model provider…"
      />
    );

  return (
    <ComposerToast
      icon={<IconWarning />}
      title="The connection to the model provider was lost"
      action={
        <Button type="button" size="sm" disabled={disabled || sending} onClick={onContinue}>
          {sending && <Spinner data-icon="inline-start" aria-hidden />}
          Continue
        </Button>
      }
    >
      {message && (
        <p className="line-clamp-3 pl-6 text-xs break-words text-muted-foreground">{message}</p>
      )}
      {error && (
        <p role="alert" className="pl-6 text-xs text-destructive">
          {error}
        </p>
      )}
    </ComposerToast>
  );
}
