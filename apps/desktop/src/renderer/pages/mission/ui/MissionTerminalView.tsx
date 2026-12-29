import { LoadingText } from "@chef/ui/components/spinner";
import type { ReactNode, Ref } from "react";

export function TerminalRegionView({
  region,
  retry,
  waiting,
  opening,
  error,
  children,
  onRetry,
}: {
  region?: Ref<HTMLElement>;
  retry?: Ref<HTMLButtonElement>;
  waiting: boolean;
  opening: boolean;
  error?: string;
  children?: ReactNode;
  onRetry(): void;
}) {
  return (
    <section
      ref={region}
      aria-label="Terminal"
      tabIndex={-1}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {waiting && (
        <div className="flex min-h-0 flex-1 flex-col items-start gap-1 bg-background px-2 py-1 font-mono text-sm text-foreground">
          {opening && (
            <p role="status" className="sr-only">
              Opening terminal…
            </p>
          )}
          {!opening && error && (
            <>
              <p role="alert" className="text-destructive">
                {error}
              </p>
              <button
                ref={retry}
                type="button"
                onClick={onRetry}
                className="text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                Press Enter to try again
              </button>
            </>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

export function TerminalScreenView({
  sessionId,
  executionId,
  restored,
  status,
  error,
  host,
  keyboardHintId,
}: {
  sessionId: string;
  executionId: string;
  restored: boolean;
  status: string;
  error?: string | null;
  host?: Ref<HTMLDivElement>;
  keyboardHintId: string;
}) {
  return (
    <div
      data-session-id={sessionId}
      data-execution-id={executionId}
      aria-busy={!restored}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <p role="status" className="sr-only">
        {restored ? status : "Restoring terminal history…"}
      </p>
      {error && (
        <p role="alert" className="sr-only">
          {error}
        </p>
      )}
      <div
        ref={host}
        className="min-h-32 min-w-0 flex-1 overflow-hidden bg-background px-2 py-1 text-foreground"
      />
      {!restored && (
        <p
          aria-hidden="true"
          className="pointer-events-none absolute top-1 left-2 font-mono text-sm transition-opacity delay-300 duration-150 starting:opacity-0 motion-reduce:transition-none"
        >
          <LoadingText>Restoring terminal…</LoadingText>
        </p>
      )}
      <p id={keyboardHintId} className="sr-only">
        Press Shift+Escape to leave terminal input. Tab and Escape go to the shell.
      </p>
    </div>
  );
}
