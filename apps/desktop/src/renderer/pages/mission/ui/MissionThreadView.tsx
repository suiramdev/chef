import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import type { ReactNode } from "react";

export function MissionThreadView({
  transcript,
  following,
  serverNotice,
  stopError,
  toasts,
  teaser,
  children,
  onJump,
}: {
  transcript: ReactNode;
  following: boolean;
  serverNotice?: ReactNode;
  stopError?: string;
  toasts?: ReactNode;
  teaser?: ReactNode;
  children: ReactNode;
  onJump(): void;
}) {
  return (
    <section
      className="flex min-h-0 min-w-0 w-full flex-1 flex-col md:px-4"
      aria-label="Mission conversation"
    >
      <div className="relative min-h-0 flex-1">
        {transcript}
        {!following && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
            <Button type="button" variant="secondary" size="sm" onClick={onJump}>
              Jump to latest
            </Button>
          </div>
        )}
      </div>
      <div className="w-full shrink-0 px-6 pt-0.5 pb-3 md:px-10">
        <div className="mx-auto w-full max-w-3xl">
          {serverNotice}
          {stopError && (
            <Alert variant="destructive" className="mb-2">
              <AlertTitle>Unable to stop the agent</AlertTitle>
              <AlertDescription>
                {stopError} Reconnect if needed, then try Stop agent again.
              </AlertDescription>
            </Alert>
          )}
          {toasts}
          <div className="relative">{teaser}</div>
          {children}
        </div>
      </div>
    </section>
  );
}

export function ThreadComposerView({ children }: { children: ReactNode }) {
  return <div className="relative">{children}</div>;
}

export function RunningSubmitView({
  send,
  stop,
  stopReason,
  stopReasonId,
}: {
  send?: ReactNode;
  stop: ReactNode;
  stopReason?: string;
  stopReasonId: string;
}) {
  return (
    <>
      {send}
      {stop}
      {stopReason && (
        <span id={stopReasonId} className="sr-only">
          {stopReason}
        </span>
      )}
    </>
  );
}
