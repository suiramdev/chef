"use client"

import { Accordion as AccordionPrimitive } from "@base-ui/react/accordion"
import { motion, useReducedMotion } from "motion/react"
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from "react"
import { useFluidHover } from "../fluid/hooks/use-fluid-hover"
import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import { fontWeights } from "../fluid/lib/font-weight"
import { useIcons } from "../fluid/lib/icon-context"
import { useShape } from "../fluid/lib/shape-context"
import { SizeProvider, useSize, type SizeVariant } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"

const AccordionMeasureContext = createContext<(() => void) | null>(null)

const TRIGGER_SELECTOR =
  ":scope > [data-slot=accordion-item] > [data-slot=accordion-header] > [data-slot=accordion-trigger]"

function assignRef<T>(target: Ref<T> | undefined, node: T | null) {
  if (typeof target === "function") target(node)
  else if (target) target.current = node
}

function Accordion({
  className,
  children,
  size,
  ref,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  onFocus,
  onBlur,
  ...props
}: AccordionPrimitive.Root.Props & { size?: SizeVariant }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const shape = useShape()
  const hover = useFluidHover(containerRef, {
    gapClick: false,
    isItemDisabled: (element) => element.hasAttribute("data-disabled"),
  })
  const { registerItem, setActiveIndex, measureItems } = hover
  const registered = useRef<HTMLElement[]>([])

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const next = Array.from(container.querySelectorAll<HTMLElement>(TRIGGER_SELECTOR))
    const previous = registered.current
    for (let i = next.length; i < previous.length; i++) registerItem(i, null)
    next.forEach((element, i) => {
      if (previous[i] !== element) registerItem(i, element)
    })
    registered.current = next
  })

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node
      assignRef(ref, node)
    },
    [ref],
  )

  const root = (
    <AccordionMeasureContext.Provider value={measureItems}>
      <AccordionPrimitive.Root
        ref={setRef}
        data-slot="accordion"
        className={(state) =>
          cn(
            "relative flex w-full flex-col gap-0.5",
            typeof className === "function" ? className(state) : className,
          )
        }
        onMouseEnter={(event) => {
          onMouseEnter?.(event)
          hover.handlers.onMouseEnter()
        }}
        onMouseMove={(event) => {
          onMouseMove?.(event)
          hover.handlers.onMouseMove(event)
        }}
        onMouseLeave={(event) => {
          onMouseLeave?.(event)
          hover.handlers.onMouseLeave()
        }}
        onFocus={(event) => {
          onFocus?.(event)
          const index = registered.current.indexOf(event.target)
          if (index !== -1) setActiveIndex(index)
        }}
        onBlur={(event) => {
          onBlur?.(event)
          if (registered.current.includes(event.target)) setActiveIndex(null)
        }}
        {...props}
      >
        <FluidHoverHighlight hover={hover} className={shape.bg} />
        {children}
      </AccordionPrimitive.Root>
    </AccordionMeasureContext.Provider>
  )

  return size ? <SizeProvider size={size}>{root}</SizeProvider> : root
}

function AccordionItem({ className, children, ...props }: AccordionPrimitive.Item.Props) {
  const shape = useShape()
  return (
    <AccordionPrimitive.Item
      data-slot="accordion-item"
      className={(state) =>
        cn(
          "group/accordion-item relative",
          typeof className === "function" ? className(state) : className,
        )
      }
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 bg-accent/20 opacity-0 transition-opacity duration-120 group-data-open/accordion-item:opacity-100 dark:bg-accent/12",
          shape.bg,
        )}
      />
      {children}
    </AccordionPrimitive.Item>
  )
}

function AccordionTrigger({
  className,
  style,
  children,
  ...props
}: AccordionPrimitive.Trigger.Props) {
  const icons = useIcons()
  const ChevronRight = icons["chevron-right"]
  const shape = useShape()
  const sizeClasses = useSize()
  return (
    <AccordionPrimitive.Header data-slot="accordion-header" className="relative z-10 flex">
      <AccordionPrimitive.Trigger
        data-slot="accordion-trigger"
        className={(state) =>
          cn(
            "group/accordion-trigger relative flex w-full flex-1 cursor-pointer items-center text-left text-muted-foreground outline-none select-none transition-[color,font-variation-settings] duration-80",
            "aria-expanded:text-foreground data-[fluid-hover-active]:text-foreground",
            "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
            "aria-disabled:pointer-events-none aria-disabled:opacity-50",
            sizeClasses.gap,
            sizeClasses.px,
            sizeClasses.variant === "compact" ? "py-1" : "py-2",
            shape.item,
            typeof className === "function" ? className(state) : className,
          )
        }
        style={(state) => ({
          fontVariationSettings: state.open ? fontWeights.semibold : fontWeights.normal,
          ...(typeof style === "function" ? style(state) : style),
        })}
        {...props}
      >
        <span className={cn("inline-grid flex-1 text-left", sizeClasses.text)}>
          <span
            aria-hidden="true"
            className="invisible col-start-1 row-start-1"
            style={{ fontVariationSettings: fontWeights.semibold }}
          >
            {children}
          </span>
          <span className="col-start-1 row-start-1">{children}</span>
        </span>
        <ChevronRight
          data-slot="accordion-trigger-icon"
          size={sizeClasses.icon}
          aria-hidden="true"
          className="pointer-events-none shrink-0"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}

function AccordionPanelBody({
  open,
  panelProps,
  renderClosed,
  className,
  children,
}: {
  open: boolean
  panelProps: HTMLAttributes<HTMLDivElement>
  renderClosed: boolean
  className?: string
  children?: ReactNode
}) {
  const measure = useContext(AccordionMeasureContext)
  const sizeClasses = useSize()
  const reduceMotion = useReducedMotion() ?? false
  const innerRef = useRef<HTMLDivElement | null>(null)
  const observerRef = useRef<ResizeObserver | null>(null)
  const [contentHeight, setContentHeight] = useState<number | null>(null)
  const [prevOpen, setPrevOpen] = useState(open)
  const [toggling, setToggling] = useState(false)
  const [exitComplete, setExitComplete] = useState(!open)
  if (prevOpen !== open) {
    setPrevOpen(open)
    setToggling(true)
  }
  if (open && exitComplete) setExitComplete(false)

  const measureRef = useCallback((element: HTMLDivElement | null) => {
    observerRef.current?.disconnect()
    observerRef.current = null
    innerRef.current = element
    if (!element) return
    if (element.offsetHeight > 0) setContentHeight(element.offsetHeight)
    const observer = new ResizeObserver(() => {
      if (element.offsetHeight > 0) setContentHeight(element.offsetHeight)
    })
    observer.observe(element)
    observerRef.current = observer
  }, [])

  useLayoutEffect(() => {
    const inner = innerRef.current
    if (open && inner && inner.offsetHeight > 0) setContentHeight(inner.offsetHeight)
  }, [open])

  const settled = !open && exitComplete
  const { hidden, ...rest } = panelProps

  return (
    <div {...rest} hidden={settled ? (hidden ?? true) : undefined}>
      <motion.div
        className="overflow-hidden"
        initial={{ height: open ? "auto" : 0 }}
        animate={{ height: open ? (contentHeight ?? 0) : 0, opacity: open ? 1 : 0 }}
        transition={
          reduceMotion || !toggling
            ? { duration: 0 }
            : open
              ? { ...spring.fast, opacity: { duration: 0.06 } }
              : { ...spring.fast.exit, opacity: { duration: 0.04 } }
        }
        onUpdate={() => measure?.()}
        onAnimationComplete={() => {
          setToggling(false)
          measure?.()
          if (!open) setExitComplete(true)
        }}
      >
        <div
          ref={measureRef}
          className={cn(
            "pt-1 text-muted-foreground [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4",
            sizeClasses.px,
            sizeClasses.text,
            sizeClasses.variant === "compact" ? "pb-2.5" : "pb-3",
            className,
          )}
        >
          {settled && !renderClosed ? null : children}
        </div>
      </motion.div>
    </div>
  )
}

function AccordionContent({
  className,
  children,
  keepMounted,
  hiddenUntilFound,
  ...props
}: AccordionPrimitive.Panel.Props) {
  return (
    <AccordionPrimitive.Panel
      data-slot="accordion-content"
      keepMounted
      hiddenUntilFound={hiddenUntilFound}
      {...props}
      render={(panelProps, state) => (
        <AccordionPanelBody
          open={state.open}
          panelProps={panelProps}
          renderClosed={!!keepMounted || !!hiddenUntilFound}
          className={typeof className === "function" ? className(state) : className}
        >
          {children}
        </AccordionPanelBody>
      )}
    />
  )
}

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
