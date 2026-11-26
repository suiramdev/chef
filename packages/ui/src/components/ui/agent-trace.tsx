import * as React from "react"
import { cn } from "cn"
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall"
import { IconChevronRightSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronRightSmall"

import { TextShimmer } from "../agentui/components/motion/text-shimmer"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible"

type AgentTraceStepStatus = "complete" | "active" | "pending" | "waiting" | "failed"

const panelMotion =
  "h-(--collapsible-panel-height) overflow-hidden motion-safe:transition-[height] motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] in-data-instant:transition-none! data-ending-style:h-0 data-starting-style:h-0"

const swapMotion =
  "transition-[opacity,filter] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 motion-safe:starting:blur-[2px]"

// SAFETY: a list that has committed once marks the steps mounted after it as streamed in; only those play an entrance, so reopening a trace never replays every step at once.
const StepsReadyContext = React.createContext<React.RefObject<boolean> | null>(null)

const SwapContext = React.createContext(false)

// SAFETY: the opened steps are a region named by the status line, so a screen reader hears the same words on the toggle and its content.
const TraceIdContext = React.createContext<string | undefined>(undefined)

/** The whole trace: a status line that folds the ordered steps of one agent Run. */
function AgentTrace({
  className,
  onKeyDownCapture,
  onPointerDownCapture,
  ...props
}: React.ComponentProps<typeof Collapsible>) {
  // SAFETY: like the other activity folds, a fold opened from the keyboard snaps open; the pointer keeps the animation.
  const [instant, setInstant] = React.useState(false)
  const id = React.useId()

  return (
    <TraceIdContext.Provider value={id}>
      <Collapsible
        data-slot="agent-trace"
        data-instant={instant || undefined}
        className={cn("w-full min-w-0 text-sm", className)}
        onKeyDownCapture={(event) => {
          setInstant(true)
          onKeyDownCapture?.(event)
        }}
        onPointerDownCapture={(event) => {
          setInstant(false)
          onPointerDownCapture?.(event)
        }}
        {...props}
      />
    </TraceIdContext.Provider>
  )
}

/** Fades its content in when `value` changes after mount, such as the status line going from working to done. */
function AgentTraceSwap({ value, className, children, ...props }: React.ComponentProps<"span"> & { value: string }) {
  const [initial] = React.useState(value)
  const swapped = value !== initial

  return (
    <SwapContext.Provider value={swapped}>
      <span
        key={value}
        data-slot="agent-trace-swap"
        className={cn(
          "inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1",
          swapped && swapMotion,
          className,
        )}
        {...props}
      >
        {children}
      </span>
    </SwapContext.Provider>
  )
}

/** The status line. Holds the live loading label while working, the summary once done. */
function AgentTraceTrigger({ className, children, ...props }: React.ComponentProps<typeof CollapsibleTrigger>) {
  const id = React.useContext(TraceIdContext)

  return (
    <CollapsibleTrigger
      id={id && `${id}-trigger`}
      data-slot="agent-trace-trigger"
      className={cn(
        "group/trigger flex min-h-7 max-w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-1 rounded-md text-left text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    >
      {children}
      <IconChevronDownSmall
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground/70 group-hover/trigger:text-foreground motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] in-data-instant:transition-none! group-data-panel-open/trigger:rotate-180"
      />
    </CollapsibleTrigger>
  )
}

/** The live part of the status line, announced politely as it changes. */
function AgentTraceStatus({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="agent-trace-status"
      role="status"
      className={cn("inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1", className)}
      {...props}
    />
  )
}

const outcomeTone = {
  default: "",
  waiting: "font-medium text-diff-modified-foreground",
  failed: "text-destructive",
  stopped: "",
} as const

/** How the Run stands on the status line: waiting for approval, failed or stopped, with its glyph. */
function AgentTraceOutcome({
  tone = "default",
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone?: keyof typeof outcomeTone; icon?: React.ReactNode }) {
  return (
    <span
      data-slot="agent-trace-outcome"
      data-tone={tone}
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0",
        outcomeTone[tone],
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </span>
  )
}

/** Who ran the trace, shown at the head of the status line. */
function AgentTraceAgent({
  avatar,
  children,
  className,
  ...props
}: React.ComponentProps<"span"> & { avatar?: React.ReactNode }) {
  return (
    <span
      data-slot="agent-trace-agent"
      className={cn("inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground", className)}
      {...props}
    >
      {avatar != null ? (
        <span aria-hidden="true" className="inline-flex size-4 shrink-0 *:size-full">
          {avatar}
        </span>
      ) : null}
      {children}
    </span>
  )
}

/** Muted, tabular detail on the status line: elapsed time, current step. */
function AgentTraceDetail({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="agent-trace-detail"
      className={cn(
        "min-w-0 truncate text-muted-foreground/80 tabular-nums before:me-1.5 before:text-muted-foreground/50 before:content-['·']",
        className,
      )}
      {...props}
    />
  )
}

/** A compact counter chip on the status line: tools run, files touched, agents contacted. */
function AgentTraceChip({
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { icon?: React.ReactNode }) {
  return (
    <span
      data-slot="agent-trace-chip"
      className={cn(
        "inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground tabular-nums [&_svg]:size-3 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </span>
  )
}

function AgentTraceChips({ className, ...props }: React.ComponentProps<"span">) {
  const swapped = React.useContext(SwapContext)

  return (
    <span
      data-slot="agent-trace-chips"
      className={cn(
        "inline-flex min-w-0 flex-wrap items-center gap-1 ps-0.5",
        swapped &&
          "*:transition-[opacity,filter] *:duration-200 *:ease-[cubic-bezier(0.23,1,0.32,1)] *:starting:opacity-0 motion-safe:*:starting:blur-[2px] *:nth-2:delay-40 *:nth-3:delay-80 *:nth-4:delay-120",
        className,
      )}
      {...props}
    />
  )
}

function AgentTraceContent({ className, children, ...props }: React.ComponentProps<typeof CollapsibleContent>) {
  const id = React.useContext(TraceIdContext)

  return (
    <CollapsibleContent
      data-slot="agent-trace-content"
      role="region"
      aria-labelledby={id && `${id}-trigger`}
      className={cn(panelMotion, className)}
      {...props}
    >
      <div className="pt-2.5 pb-1">{children}</div>
    </CollapsibleContent>
  )
}

/** The ordered steps. A rail joins the icon of each step to the next. */
function AgentTraceSteps({ className, ...props }: React.ComponentProps<"ol">) {
  const ready = React.useRef(false)

  React.useEffect(() => {
    ready.current = true
  }, [])

  return (
    <StepsReadyContext.Provider value={ready}>
      <ol data-slot="agent-trace-steps" className={cn("min-w-0", className)} {...props} />
    </StepsReadyContext.Provider>
  )
}

const nodeTone: Record<AgentTraceStepStatus, string> = {
  complete: "text-muted-foreground",
  active: "text-foreground before:bg-foreground/8",
  pending: "text-muted-foreground/45",
  waiting: "text-diff-modified-foreground before:bg-diff-modified-foreground/12",
  failed: "text-destructive before:bg-destructive/10",
}

const titleTone: Record<AgentTraceStepStatus, string> = {
  complete: "text-foreground/90",
  active: "text-foreground",
  pending: "text-muted-foreground/70",
  waiting: "text-foreground",
  failed: "text-destructive",
}

type AgentTraceStepProps = Omit<React.ComponentProps<"li">, "title"> & {
  /** The step glyph. Each kind of work gets its own icon. */
  icon?: React.ReactNode
  /** Replaces the icon with an agent's avatar, for a step spent talking to that agent. */
  avatar?: React.ReactNode
  status?: AgentTraceStepStatus
  title: React.ReactNode
  /** Duration, count or result, set beside the title. */
  meta?: React.ReactNode
  /** Folds the step's details behind its title, like a group of file reads. */
  collapsible?: boolean
  defaultOpen?: boolean
}

function AgentTraceStep({
  icon,
  avatar,
  status = "complete",
  title,
  meta,
  collapsible = false,
  defaultOpen = false,
  className,
  children,
  ...props
}: AgentTraceStepProps) {
  const ready = React.useContext(StepsReadyContext)
  const [entering] = React.useState(() => ready?.current ?? false)
  const [initialStatus] = React.useState(status)
  const swapped = status !== initialStatus

  const label =
    status === "active" ? (
      <TextShimmer duration={1.8} className="font-medium">
        {title}
      </TextShimmer>
    ) : (
      title
    )

  const heading = (
    <span key={status} className={cn("flex min-w-0 flex-wrap items-baseline gap-x-2", swapped && swapMotion)}>
      <span className={cn("min-w-0 font-medium wrap-anywhere", titleTone[status])}>{label}</span>
      {meta != null ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{meta}</span> : null}
    </span>
  )

  const body =
    children != null ? (
      <div data-slot="agent-trace-step-body" className="mt-1.5 min-w-0 space-y-2">
        {children}
      </div>
    ) : null

  return (
    <li
      data-slot="agent-trace-step"
      data-status={status}
      data-entering={entering || undefined}
      className={cn(
        "group/step relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 pb-3.5 last:pb-0 transition-[opacity,translate,height,padding-bottom] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:[interpolate-size:allow-keywords] motion-reduce:transition-opacity motion-reduce:duration-150",
        // SAFETY: a streamed step grows from zero height while it fades in, so the steps and messages below it glide down instead of jumping.
        "data-entering:overflow-clip data-entering:[overflow-clip-margin:--spacing(1)] data-entering:starting:opacity-0 data-entering:motion-safe:starting:h-0 data-entering:motion-safe:starting:pb-0 data-entering:motion-safe:starting:translate-y-1",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="absolute top-6 bottom-1 left-[calc(0.625rem-0.5px)] w-px bg-border group-last/step:hidden group-data-[status=active]/step:bg-transparent group-data-[status=active]/step:bg-linear-to-b group-data-[status=active]/step:from-border group-data-[status=active]/step:to-transparent"
      />
      <span
        aria-hidden="true"
        data-slot="agent-trace-node"
        className={cn(
          "relative grid size-5 place-items-center before:absolute before:inset-0 before:rounded-full [&_svg]:relative [&_svg]:size-3.5",
          avatar != null ? "before:hidden" : nodeTone[status],
        )}
      >
        {avatar != null ? (
          <span className="relative inline-flex size-5 overflow-hidden rounded-full *:size-full">{avatar}</span>
        ) : (
          icon
        )}
      </span>
      <div className="min-w-0">
        {collapsible && children != null ? (
          <Collapsible defaultOpen={defaultOpen}>
            <CollapsibleTrigger className="group/step-trigger flex min-h-5 max-w-full cursor-pointer flex-wrap items-baseline gap-x-2 rounded-sm text-left leading-5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
              {heading}
              <IconChevronRightSmall
                aria-hidden="true"
                className="size-4 shrink-0 self-center text-muted-foreground/70 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)] in-data-instant:transition-none! group-data-panel-open/step-trigger:rotate-90"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className={panelMotion}>{body}</CollapsibleContent>
          </Collapsible>
        ) : (
          <>
            <div className="flex min-h-5 flex-wrap items-baseline gap-x-2 leading-5">{heading}</div>
            {body}
          </>
        )}
      </div>
    </li>
  )
}

/** Free reasoning text, quieter than the answer it leads to. */
function AgentTraceThought({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="agent-trace-thought"
      className={cn("leading-5 whitespace-pre-wrap text-muted-foreground wrap-anywhere", className)}
      {...props}
    />
  )
}

/** A command, path or pattern, set as a mono chip. */
function AgentTraceCode({
  icon,
  className,
  children,
  ...props
}: React.ComponentProps<"code"> & { icon?: React.ReactNode }) {
  return (
    <code
      data-slot="agent-trace-code"
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-muted px-1.5 py-0.5 align-middle font-mono text-xs text-muted-foreground [&_svg]:size-3 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      <span className="min-w-0 truncate">{children}</span>
    </code>
  )
}

function AgentTraceCodes({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="agent-trace-codes" className={cn("flex flex-wrap gap-1", className)} {...props} />
}

/** Lines added and removed by an edit. */
function AgentTraceDiff({
  additions,
  deletions,
  className,
  ...props
}: React.ComponentProps<"span"> & { additions?: number; deletions?: number }) {
  return (
    <span
      data-slot="agent-trace-diff"
      className={cn("inline-flex items-center gap-1.5 font-mono text-xs tabular-nums", className)}
      {...props}
    >
      {additions != null ? (
        <span className="text-diff-added-foreground">
          <span className="sr-only">{additions} lines added</span>
          <span aria-hidden="true">+{additions}</span>
        </span>
      ) : null}
      {deletions != null ? (
        <span className="text-diff-removed-foreground">
          <span className="sr-only">{deletions} lines removed</span>
          <span aria-hidden="true">−{deletions}</span>
        </span>
      ) : null}
    </span>
  )
}

/** The tail of a command's output. */
function AgentTraceOutput({
  status,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { status?: React.ReactNode }) {
  return (
    <div
      data-slot="agent-trace-output"
      className={cn("overflow-hidden rounded-lg border border-border/70 bg-muted/40", className)}
      {...props}
    >
      <pre className="max-h-28 overflow-auto px-2.5 py-2 font-mono text-xs leading-5 whitespace-pre-wrap text-muted-foreground wrap-anywhere">
        {children}
      </pre>
      {status != null ? (
        <div className="border-t border-border/70 px-2.5 py-1 font-mono text-[11px] text-muted-foreground/80">
          {status}
        </div>
      ) : null}
    </div>
  )
}

/** An exchange between two agents, inside the step that contacted the other agent. */
function AgentTraceConversation({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-trace-conversation"
      role="log"
      className={cn("min-w-0 space-y-2.5 rounded-xl border border-border/70 bg-card/60 p-2.5", className)}
      {...props}
    />
  )
}

function AgentTraceMessage({
  author,
  avatar,
  meta,
  live = false,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  author: React.ReactNode
  avatar?: React.ReactNode
  meta?: React.ReactNode
  /** The author is still writing: the name shimmers until the text lands. */
  live?: boolean
}) {
  return (
    <div data-slot="agent-trace-message" className={cn("min-w-0", className)} {...props}>
      <div className="flex min-h-5 items-center gap-1.5 text-xs">
        {avatar != null ? (
          <span aria-hidden="true" className="inline-flex size-4 shrink-0 *:size-full">
            {avatar}
          </span>
        ) : null}
        <span data-slot="agent-trace-message-author" className="font-medium text-foreground">
          {live ? <TextShimmer duration={1.8}>{author}</TextShimmer> : author}
        </span>
        {meta != null ? <span className="text-muted-foreground tabular-nums">{meta}</span> : null}
      </div>
      {children != null ? (
        <div
          data-slot="agent-trace-message-content"
          className="mt-1 ms-5.5 min-w-0 space-y-2 leading-5 text-foreground/90 wrap-anywhere"
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}

export {
  AgentTrace,
  AgentTraceAgent,
  AgentTraceChip,
  AgentTraceChips,
  AgentTraceCode,
  AgentTraceCodes,
  AgentTraceContent,
  AgentTraceConversation,
  AgentTraceDetail,
  AgentTraceDiff,
  AgentTraceMessage,
  AgentTraceOutput,
  AgentTraceOutcome,
  AgentTraceStatus,
  AgentTraceStep,
  AgentTraceSteps,
  AgentTraceSwap,
  AgentTraceThought,
  AgentTraceTrigger,
  type AgentTraceStepStatus,
}
