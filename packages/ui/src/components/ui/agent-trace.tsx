"use client"

import * as React from "react"
import { animate, motion, useReducedMotion } from "motion/react"
import { IconDisclosure } from "@pixilui/icons/react/disclosure"
import { IconForward } from "@pixilui/icons/react/forward"

import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"
import { AgentFold, AgentFoldPanel, AgentFoldTrigger } from "./agent-fold"

type AgentTraceStepStatus = "complete" | "active" | "pending" | "waiting" | "failed"

const chipStagger = spring.fast.duration / 2

const StepsReadyContext = React.createContext<React.RefObject<boolean> | null>(null)

const SwapContext = React.createContext(false)

const TraceIdContext = React.createContext<string | undefined>(undefined)

function swapKeyframes(reduced: boolean) {
  return reduced ? { opacity: [0, 1] } : { opacity: [0, 1], filter: ["blur(2px)", "blur(0px)"] }
}

function swapTransition(delay = 0) {
  return { ...spring.moderate, delay, filter: { duration: spring.moderate.duration, delay } }
}

function useSwapMotion(swapped: boolean) {
  const reduced = useReducedMotion() ?? false
  if (!swapped) return {}
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, filter: "blur(2px)" },
    animate: reduced ? { opacity: 1 } : { opacity: 1, filter: "blur(0px)" },
    transition: swapTransition(),
  }
}

function useSwapEntrance(swapped: boolean, key: string, ref?: React.Ref<HTMLSpanElement>) {
  const node = React.useRef<HTMLSpanElement | null>(null)
  const reduced = useReducedMotion() ?? false

  React.useLayoutEffect(() => {
    if (!swapped || !node.current) return
    const controls = animate(node.current, swapKeyframes(reduced), swapTransition())
    return () => controls.stop()
  }, [swapped, key, reduced])

  return React.useCallback(
    (element: HTMLSpanElement | null) => {
      node.current = element
      if (typeof ref === "function") ref(element)
      else if (ref) ref.current = element
    },
    [ref],
  )
}

function AgentTrace({ className, ...props }: React.ComponentProps<typeof AgentFold>) {
  const id = React.useId()

  return (
    <TraceIdContext.Provider value={id}>
      <AgentFold
        data-slot="agent-trace"
        className={cn("w-full min-w-0 text-body", className)}
        {...props}
      />
    </TraceIdContext.Provider>
  )
}

function AgentTraceSwap({
  value,
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<"span"> & { value: string }) {
  const [initial] = React.useState(value)
  const swapped = value !== initial
  const setRef = useSwapEntrance(swapped, value, ref)

  return (
    <SwapContext.Provider value={swapped}>
      <span
        key={value}
        ref={setRef}
        data-slot="agent-trace-swap"
        className={cn(
          "inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1",
          className,
        )}
        {...props}
      >
        {children}
      </span>
    </SwapContext.Provider>
  )
}

function AgentTraceTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AgentFoldTrigger>) {
  const id = React.useContext(TraceIdContext)

  return (
    <AgentFoldTrigger
      id={id && `${id}-trigger`}
      data-slot="agent-trace-trigger"
      className={cn(
        "group/trigger flex min-h-7 max-w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-1.5 gap-y-1 rounded-md text-left text-muted-foreground outline-none transition-colors duration-80 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      {children}
      <IconDisclosure className="size-4 shrink-0 text-muted-foreground transition-colors duration-80 group-hover/trigger:text-foreground group-aria-expanded/trigger:text-foreground" />
    </AgentFoldTrigger>
  )
}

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
      data-pxi-play={tone === "waiting" || undefined}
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

function AgentTraceAgent({
  avatar,
  children,
  className,
  ...props
}: React.ComponentProps<"span"> & { avatar?: React.ReactNode }) {
  return (
    <span
      data-slot="agent-trace-agent"
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground",
        className,
      )}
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

function AgentTraceDetail({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="agent-trace-detail"
      className={cn(
        "min-w-0 truncate text-muted-foreground tabular-nums before:me-1.5 before:text-muted-foreground/50 before:content-['·']",
        className,
      )}
      {...props}
    />
  )
}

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
        "inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-full bg-hover px-2 text-caption font-medium text-muted-foreground tabular-nums [&_svg]:size-3 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </span>
  )
}

function AgentTraceChips({ className, children, ...props }: React.ComponentProps<"span">) {
  const swapped = React.useContext(SwapContext)
  const reduced = useReducedMotion() ?? false

  return (
    <span
      data-slot="agent-trace-chips"
      className={cn("inline-flex min-w-0 flex-wrap items-center gap-1 ps-0.5", className)}
      {...props}
    >
      {swapped
        ? React.Children.map(children, (child, index) => (
            <motion.span
              className="inline-flex max-w-full min-w-0"
              initial={reduced ? { opacity: 0 } : { opacity: 0, filter: "blur(2px)" }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, filter: "blur(0px)" }}
              transition={swapTransition(index * chipStagger)}
            >
              {child}
            </motion.span>
          ))
        : children}
    </span>
  )
}

function AgentTraceContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof AgentFoldPanel>) {
  const id = React.useContext(TraceIdContext)

  return (
    <AgentFoldPanel
      data-slot="agent-trace-content"
      role="region"
      aria-labelledby={id && `${id}-trigger`}
      className={className}
      {...props}
    >
      <div className="pt-2.5 pb-1">{children}</div>
    </AgentFoldPanel>
  )
}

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
  active: "text-foreground",
  pending: "text-muted-foreground/45",
  waiting: "text-diff-modified-foreground",
  failed: "text-destructive",
}

const titleTone: Record<AgentTraceStepStatus, string> = {
  complete: "text-foreground/90",
  active: "text-foreground",
  pending: "text-muted-foreground/70",
  waiting: "text-foreground",
  failed: "text-destructive",
}

type AgentTraceStepProps = Omit<React.ComponentProps<"li">, "title"> & {
  icon?: React.ReactNode
  avatar?: React.ReactNode
  status?: AgentTraceStepStatus
  title: React.ReactNode
  meta?: React.ReactNode
  summary?: React.ReactNode
  collapsible?: boolean
  defaultOpen?: boolean
}

function AgentTraceStep({
  icon,
  avatar,
  status = "complete",
  title,
  meta,
  summary,
  collapsible = false,
  defaultOpen = false,
  className,
  children,
  ...props
}: AgentTraceStepProps) {
  const ready = React.useContext(StepsReadyContext)
  const reduced = useReducedMotion() ?? false
  const [entering, setEntering] = React.useState(() => ready?.current ?? false)
  const [initialStatus] = React.useState(status)
  const swapped = status !== initialStatus
  const swap = useSwapMotion(swapped)
  const [hovered, setHovered] = React.useState(false)
  const live = status === "active" || status === "waiting"

  const label = (
    <span className={cn(status === "active" && "shimmer-text motion-reduce:animate-none")}>
      {title}
    </span>
  )

  const metaNode =
    meta != null ? (
      <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{meta}</span>
    ) : null

  const heading =
    summary != null ? (
      <motion.span key={status} className="flex min-w-0 flex-1 items-baseline gap-x-2" {...swap}>
        <span className={cn("max-w-full shrink-0 truncate font-medium", titleTone[status])}>
          {label}
        </span>
        <span
          data-slot="agent-trace-step-summary"
          className="min-w-0 flex-1 truncate font-mono text-caption text-muted-foreground group-data-panel-open/step-trigger:hidden"
        >
          {summary}
        </span>
        {metaNode}
      </motion.span>
    ) : (
      <motion.span key={status} className="flex min-w-0 flex-wrap items-baseline gap-x-2" {...swap}>
        <span className={cn("min-w-0 font-medium wrap-anywhere", titleTone[status])}>{label}</span>
        {metaNode}
      </motion.span>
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
      className={cn("group/step min-w-0", className)}
      {...props}
    >
      <motion.div
        className={cn(entering && "overflow-clip [overflow-clip-margin:--spacing(1)]")}
        initial={entering ? (reduced ? { opacity: 0 } : { opacity: 0, height: 0, y: 4 }) : false}
        animate={reduced ? { opacity: 1 } : { opacity: 1, height: "auto", y: 0 }}
        transition={spring.moderate}
        onAnimationComplete={() => setEntering(false)}
      >
        <div className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2.5 pb-3.5 group-last/step:pb-0">
          <span
            aria-hidden="true"
            className="absolute top-6 bottom-1 left-[calc(0.625rem-0.5px)] w-px bg-border group-last/step:hidden group-data-[status=active]/step:bg-transparent group-data-[status=active]/step:bg-linear-to-b group-data-[status=active]/step:from-border group-data-[status=active]/step:to-transparent"
          />
          <span
            aria-hidden="true"
            data-slot="agent-trace-node"
            data-working={status === "active" || undefined}
            data-pxi-play={live || hovered || undefined}
            className={cn(
              "relative grid size-5 place-items-center [&_svg]:size-3.5",
              avatar != null ? undefined : nodeTone[status],
            )}
          >
            {avatar != null ? (
              <span className="relative inline-flex size-5 overflow-hidden rounded-full *:size-full">
                {avatar}
              </span>
            ) : (
              icon
            )}
          </span>
          <div className="min-w-0">
            {collapsible && children != null ? (
              <AgentFold defaultOpen={defaultOpen}>
                <AgentFoldTrigger
                  onPointerEnter={() => setHovered(true)}
                  onPointerLeave={() => setHovered(false)}
                  className={cn(
                    "group/step-trigger flex min-h-5 max-w-full cursor-pointer items-baseline gap-x-2 rounded-sm text-left text-body outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    summary != null ? "w-full" : "flex-wrap",
                  )}
                >
                  {heading}
                  <IconForward className="size-4 shrink-0 self-center text-muted-foreground transition-colors duration-80 group-hover/step-trigger:text-foreground group-aria-expanded/step-trigger:text-foreground" />
                </AgentFoldTrigger>
                <AgentFoldPanel>{body}</AgentFoldPanel>
              </AgentFold>
            ) : (
              <>
                <div
                  className={cn(
                    "flex min-h-5 items-baseline gap-x-2 text-body",
                    summary == null && "flex-wrap",
                  )}
                >
                  {heading}
                </div>
                {body}
              </>
            )}
          </div>
        </div>
      </motion.div>
    </li>
  )
}

function AgentTraceLive({
  open,
  stepKey,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof AgentFoldPanel>, "children"> & {
  open: boolean
  stepKey: React.Key
  children?: React.ReactNode
}) {
  const [initialKey] = React.useState(stepKey)
  const reduced = useReducedMotion() ?? false
  const fresh = stepKey !== initialKey

  return (
    <AgentFold open={open}>
      <AgentFoldPanel data-slot="agent-trace-live-step" className={className} {...props}>
        <motion.div
          key={stepKey}
          className="space-y-1.5 pt-1.5"
          initial={
            fresh ? (reduced ? { opacity: 0 } : { opacity: 0, y: 4, filter: "blur(2px)" }) : false
          }
          animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0, filter: "blur(0px)" }}
          transition={spring.moderate}
        >
          {children}
        </motion.div>
      </AgentFoldPanel>
    </AgentFold>
  )
}

function AgentTraceThought({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="agent-trace-thought"
      className={cn("text-body whitespace-pre-wrap text-muted-foreground wrap-anywhere", className)}
      {...props}
    />
  )
}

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
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-hover px-1.5 py-0.5 align-middle font-mono text-caption text-muted-foreground [&_svg]:size-3 [&_svg]:shrink-0",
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
  return (
    <div
      data-slot="agent-trace-codes"
      className={cn("flex flex-wrap gap-1", className)}
      {...props}
    />
  )
}

function AgentTraceKinds({ className, ...props }: React.ComponentProps<"span">) {
  const [ready, setReady] = React.useState(false)

  React.useEffect(() => setReady(true), [])

  return (
    <span
      data-slot="agent-trace-kinds"
      data-ready={ready || undefined}
      className={cn(
        "inline-flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0",
        "*:inline-flex *:transition-[opacity,scale] *:duration-200 *:ease-[cubic-bezier(0.23,1,0.32,1)] data-ready:*:starting:opacity-0 data-ready:motion-safe:*:starting:scale-90",
        className,
      )}
      {...props}
    />
  )
}

function AgentTraceDetails({ className, ...props }: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="agent-trace-details"
      className={cn("min-w-0 space-y-2 rounded-lg bg-surface-2 p-2.5 shadow-surface-1", className)}
      {...props}
    />
  )
}

function AgentTraceField({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { label: React.ReactNode }) {
  return (
    <div data-slot="agent-trace-field" className={cn("min-w-0 space-y-1", className)} {...props}>
      <dt className="text-caption font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-body text-foreground/90 wrap-anywhere">{children}</dd>
    </div>
  )
}

function AgentTraceOutput({ className, ...props }: React.ComponentProps<"pre">) {
  return (
    <pre
      data-slot="agent-trace-output"
      tabIndex={0}
      className={cn(
        "max-h-60 min-w-0 overflow-auto rounded-md bg-hover px-2 py-1.5 font-mono text-caption leading-5 whitespace-pre-wrap text-muted-foreground wrap-anywhere outline-none focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
      {...props}
    />
  )
}

function AgentTraceConversation({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-trace-conversation"
      role="log"
      className={cn(
        "min-w-0 space-y-2.5 rounded-xl bg-surface-2 p-2.5 shadow-surface-1",
        className,
      )}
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
  live?: boolean
}) {
  return (
    <div data-slot="agent-trace-message" className={cn("min-w-0", className)} {...props}>
      <div className="flex min-h-5 items-center gap-1.5 text-caption">
        {avatar != null ? (
          <span aria-hidden="true" className="inline-flex size-4 shrink-0 *:size-full">
            {avatar}
          </span>
        ) : null}
        <span
          data-slot="agent-trace-message-author"
          className={cn(
            "font-medium text-foreground",
            live && "shimmer-text motion-reduce:animate-none",
          )}
        >
          {author}
        </span>
        {meta != null ? <span className="text-muted-foreground tabular-nums">{meta}</span> : null}
      </div>
      {children != null ? (
        <div
          data-slot="agent-trace-message-content"
          className="mt-1 ms-5.5 min-w-0 space-y-2 text-body text-foreground/90 wrap-anywhere"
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
  AgentTraceDetails,
  AgentTraceField,
  AgentTraceKinds,
  AgentTraceLive,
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
