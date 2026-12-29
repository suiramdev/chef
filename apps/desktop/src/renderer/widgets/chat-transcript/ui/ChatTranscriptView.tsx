import { MessageScroller } from "@chef/ui/agentui/message-scroller";
import { Alert, AlertDescription, AlertTitle } from "@chef/ui/components/alert";
import { Button } from "@chef/ui/components/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@chef/ui/components/collapsible";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@chef/ui/components/empty";
import { Marker, MarkerContent, MarkerIcon } from "@chef/ui/components/marker";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Separator } from "@chef/ui/components/separator";
import { LoadingText, Spinner } from "@chef/ui/components/spinner";
import { Elevated } from "@chef/ui/fluid/elevated";
import { IconForward } from "@pixilui/icons/react/forward";
import { IconInfo } from "@pixilui/icons/react/info";
import { IconWarning } from "@pixilui/icons/react/warning";
import { useState, type ReactNode, type RefObject } from "react";

export function WithdrawnInterfaceView({ title }: { title: string }) {
  return (
    <p className="offscreen-entry text-sm text-muted-foreground">
      {title ? `“${title}” couldn't be shown.` : "This interface couldn't be shown."}
    </p>
  );
}

export function InterfaceView({
  title,
  continued,
  expandable,
  children,
}: {
  title: string;
  continued: boolean;
  expandable: boolean;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="offscreen-entry flex w-full min-w-0 items-start gap-2.5">
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        {continued ? null : (
          <p className="text-xs font-normal text-muted-foreground">{title || "Interface"}</p>
        )}
        <Elevated offset={2} shadowLevel={2} className="relative w-full min-w-0 rounded-2xl p-3">
          <div className={expanded ? "" : "max-h-112 overflow-y-auto"}>{children}</div>
        </Elevated>
        {expandable && (
          <Button variant="ghost" size="sm" onClick={() => setExpanded((open) => !open)}>
            {expanded ? "Collapse" : "Expand"}
          </Button>
        )}
      </div>
    </div>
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
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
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

export function AuthorInitialView({ name }: { name: string }) {
  return (
    <span className="grid size-5.5 place-items-center rounded-full bg-muted text-muted-foreground">
      <span className="text-xs font-semibold">{name.slice(0, 1).toUpperCase()}</span>
    </span>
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

export function StatusMessageView({ text, preparing }: { text: string; preparing: boolean }) {
  return preparing ? (
    <p className="flex min-h-7 items-center gap-1.5 text-sm break-words text-muted-foreground transition duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-0.5 motion-safe:starting:blur-xs motion-reduce:transition-opacity">
      <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
      <span className="min-w-0">{text}</span>
    </p>
  ) : (
    <p className="text-sm break-words">{text}</p>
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
  onRetry,
}: {
  issue: keyof typeof issues;
  message?: string | null;
  error?: string;
  onRetry?(): void;
}) {
  const { title, advice } = issues[issue];

  return (
    <Alert variant="destructive">
      <IconWarning aria-hidden="true" />
      <AlertTitle>
        <h2>{title}</h2>
      </AlertTitle>
      <AlertDescription>
        <p>{advice}</p>
        {(message || error) && (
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
        {onRetry && (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Retry thread
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

export function InterlocutorDividerView({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div
      role="separator"
      aria-label={`Now talking with ${name}`}
      className="flex items-center gap-3"
    >
      <Separator className="flex-1" aria-hidden="true" />
      <span className="shrink-0 text-xs text-muted-foreground">
        Now talking with <span className="font-medium text-foreground">{children}</span>
      </span>
      <Separator className="flex-1" aria-hidden="true" />
    </div>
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
        navigation="rail"
        contentClassName="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-1 pb-10"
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
