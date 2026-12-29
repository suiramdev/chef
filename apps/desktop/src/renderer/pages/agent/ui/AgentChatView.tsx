import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Spinner } from "@chef/ui/components/spinner";
import type { ReactNode, Ref } from "react";

export function EarlierMessagesView({
  ref,
  loading,
  onLoad,
}: {
  ref?: Ref<HTMLDivElement>;
  loading: boolean;
  onLoad(): void;
}) {
  return (
    <div ref={ref} data-history-edge className="flex justify-center">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-busy={loading}
        disabled={loading}
        onClick={onLoad}
      >
        {loading && <Spinner aria-hidden="true" role={undefined} />}
        {loading ? "Loading earlier messages…" : "Load earlier messages"}
      </Button>
    </div>
  );
}

export function AgentIntroView({
  name,
  title,
  description,
}: {
  name: string;
  title: string;
  description: string;
}) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>
          <h2>Start a chat with {name}</h2>
        </EmptyTitle>
        <EmptyDescription>
          {description || `${name}, ${title}. Ask anything to get started.`}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function ChatUnavailable({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <Alert variant="destructive" className="mx-auto mt-6 max-w-3xl">
      <AlertTitle>
        <h2>Chat unavailable</h2>
      </AlertTitle>
      <AlertDescription>
        <p>{message}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export function StopFailed({ name, message }: { name: string; message: string }) {
  return (
    <Alert variant="destructive" className="mb-2">
      <AlertTitle>Unable to stop {name}</AlertTitle>
      <AlertDescription>{message} Reconnect if needed, then try Stop agent again.</AlertDescription>
    </Alert>
  );
}

export function AgentChatView({
  name,
  status,
  transcript,
  scrolledUp,
  onJump,
  children,
}: {
  name: string;
  status: string;
  transcript: ReactNode;
  scrolledUp: boolean;
  onJump(): void;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`Chat with ${name}`}
      className="flex min-h-0 w-full min-w-0 flex-1 flex-col px-4"
    >
      <span role="status" className="sr-only">
        {status}
      </span>
      <div className="relative min-h-0 flex-1">
        {transcript}
        {scrolledUp && (
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2">
            <Button type="button" variant="secondary" size="sm" onClick={onJump}>
              Jump to latest
            </Button>
          </div>
        )}
      </div>
      <div className="w-full shrink-0 px-10 pt-0.5 pb-3">
        <div className="mx-auto w-full max-w-3xl">{children}</div>
      </div>
    </section>
  );
}
