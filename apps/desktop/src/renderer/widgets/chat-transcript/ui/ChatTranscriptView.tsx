import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { Alert, AlertDescription } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { LoadingText } from "@chef/ui/components/spinner";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconWarning } from "@pixilui/icons/react/warning";
import { useState, type ReactNode, type RefObject } from "react";

import { MessageBubble } from "./thread-transcript";

export function WithdrawnInterfaceView({ title }: { title: string }) {
  return (
    <p className="text-body text-muted-foreground">
      {title ? `“${title}” couldn't be shown.` : "This interface couldn't be shown."}
    </p>
  );
}

export function ErrorNoticeView({ text }: { text: string }) {
  return (
    <Alert variant="destructive">
      <IconWarning aria-hidden="true" />
      <AlertDescription>
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </AlertDescription>
    </Alert>
  );
}

export function ChefNoticeView({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-2 text-body text-muted-foreground">
      <IconInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

export function ExtensionNoticeView({
  source,
  level,
  text,
}: {
  source: string | null;
  level: "warning" | "note";
  text: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen} role="status">
      <Marker render={<CollapsibleTrigger />}>
        <MarkerIcon>{level === "warning" ? <IconWarning /> : <IconInfo />}</MarkerIcon>
        <MarkerContent>
          {source ?? "An extension"} reported {level === "warning" ? "a warning" : "a note"}
        </MarkerContent>
        <MarkerIcon>
          <IconForward />
        </MarkerIcon>
      </Marker>
      <CollapsibleContent>
        <Marker>
          <MarkerIcon />
          <MarkerContent className="whitespace-pre-wrap">{text}</MarkerContent>
        </Marker>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function NoAnswerTextView({ live }: { live: boolean }) {
  return (
    <p className="text-muted-foreground">
      {live ? <LoadingText>Waiting for the agent…</LoadingText> : "No response text was returned."}
    </p>
  );
}

export function RestoringView() {
  return (
    <div className="flex items-center justify-center transition-opacity delay-300 starting:opacity-0">
      <LoadingText>Restoring conversation…</LoadingText>
    </div>
  );
}

export function EmptyTranscriptView() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>
          <h2>No messages yet</h2>
        </EmptyTitle>
        <EmptyDescription>Send a message to continue this conversation.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

const issues = {
  failed: {
    title: "Response failed",
    advice: "Review the error details, then send a message when ready.",
  },
  interrupted: {
    title: "Response interrupted",
    advice: "The response was interrupted. Send a message to continue.",
  },
  unavailable: {
    title: "Conversation history unavailable",
    advice: "Retry loading the transcript before sending another message.",
  },
};

export function ResponseIssueView({
  issue,
  message,
  error,
  explained = false,
  onChooseModel,
  onRetry,
}: {
  issue: keyof typeof issues;
  message?: string | null;
  error?: string;
  explained?: boolean;
  onChooseModel?(): void;
  onRetry?(): void;
}) {
  const { title, advice } = issues[issue];
  const reason = issue === "failed" && explained && message ? message : null;

  return (
    <MessageBubble from="assistant">
      <div role="alert" className="flex min-w-0 flex-col items-start gap-2">
        <h2 className="text-body weight-semibold text-destructive">{title}</h2>
        <p>{reason ?? advice}</p>
        {!reason && (message || error) && (
          <details>
            <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">
              Error details
            </summary>
            <ScrollArea
              className="mt-2 flex max-h-40 flex-col break-words"
              viewportProps={{
                role: "region",
                "aria-label": "Technical error details",
              }}
            >
              {message && (
                <pre className="font-mono whitespace-pre-wrap break-words">{message}</pre>
              )}
              {error && error !== message && (
                <pre className="font-mono whitespace-pre-wrap break-words">{error}</pre>
              )}
            </ScrollArea>
          </details>
        )}
        {onChooseModel && (
          <Button type="button" variant="outline" size="sm" onClick={onChooseModel}>
            Choose another model
          </Button>
        )}
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Retry thread
          </Button>
        )}
      </div>
    </MessageBubble>
  );
}

export function ChatTranscriptView({
  find,
  busy,
  viewportRef,
  leaveLiveEdgeRef,
  onFollowChange,
  children,
}: {
  find?: ReactNode;
  busy: boolean;
  viewportRef: RefObject<HTMLElement | null>;
  leaveLiveEdgeRef: RefObject<(() => void) | null>;
  onFollowChange(following: boolean): void;
  children: ReactNode;
}) {
  return (
    <div className="relative h-full">
      {find}
      <MessageScroller
        className="h-full"
        contentClassName="mx-auto flex w-full max-w-3xl flex-col gap-2 pt-6 pb-10"
        smooth={false}
        onFollowChange={onFollowChange}
        viewportRef={viewportRef}
        leaveLiveEdgeRef={leaveLiveEdgeRef}
        viewportProps={{
          role: "region",
          "aria-label": "Conversation transcript",
          tabIndex: 0,
        }}
        contentProps={{
          role: "log",
          "aria-label": "Messages",
          "aria-live": "polite",
          "aria-relevant": "additions text",
          "aria-busy": busy,
        }}
      >
        {children}
      </MessageScroller>
    </div>
  );
}
