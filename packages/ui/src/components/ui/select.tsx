"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"
import { AnimatePresence, motion } from "motion/react"
import { IconChevronUp } from "@pixilui/icons/react/chevron-up"
import { IconDisclosure } from "@pixilui/icons/react/disclosure"

import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import {
  useFluidHover,
  useRegisterFluidHoverItem,
  type FluidHoverActiveStore,
} from "../fluid/hooks/use-fluid-hover"
import { useKeyboardNavGate } from "../fluid/hooks/use-keyboard-nav-gate"
import { isDisabledRow, popupMotionClass } from "../fluid/lib/popup"
import { usePopupShape, useShape } from "../fluid/lib/shape-context"
import { typeClass, useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { surfaceClasses } from "../fluid/lib/surface-classes"
import { SurfaceProvider, useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"
import { motionSafeProps, usePopupExit } from "./popup-exit"

const SELECTION_ACK_MS = 300
const POPUP_OFFSET = 2
const POPUP_SHADOW = 3

type SelectActions = SelectPrimitive.Root.Actions

type SelectContextValue = {
  open: boolean
  actionsRef: React.RefObject<SelectActions | null>
  selection: number
}

const SelectContext = React.createContext<SelectContextValue | null>(null)

type SelectContentContextValue = {
  registerItem: (index: number, element: HTMLElement | null) => void
  activeStore: FluidHoverActiveStore
}

const SelectContentContext = React.createContext<SelectContentContextValue | null>(null)

function Select<Value, Multiple extends boolean | undefined = false>({
  open: openProp,
  defaultOpen,
  onOpenChange,
  actionsRef: actionsRefProp,
  onValueChange,
  ...props
}: SelectPrimitive.Root.Props<Value, Multiple>) {
  const {
    open,
    rootOpen,
    actionsRef,
    onOpenChange: handleOpenChange,
  } = usePopupExit({
    open: openProp,
    defaultOpen,
    onOpenChange,
    actionsRef: actionsRefProp,
    tier: spring.fast,
    closeDelay: (details) => (details.reason === "item-press" ? SELECTION_ACK_MS : 0),
  })
  const [selection, setSelection] = React.useState(0)
  const context = React.useMemo(
    () => ({ open, actionsRef, selection }),
    [open, actionsRef, selection],
  )

  return (
    <SelectContext.Provider value={context}>
      <SelectPrimitive.Root
        {...props}
        open={rootOpen}
        onOpenChange={handleOpenChange}
        actionsRef={actionsRef}
        onValueChange={(value, details) => {
          setSelection((count) => count + 1)
          onValueChange?.(value, details)
        }}
      />
    </SelectContext.Provider>
  )
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("flex scroll-my-1 flex-col gap-0.5", className)}
      {...props}
    />
  )
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={cn(
        "flex min-w-0 flex-1 truncate text-left data-placeholder:text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: SelectPrimitive.Trigger.Props & {
  size?: "sm" | "default"
}) {
  const shape = useShape()
  const sizeClasses = useSize(size === "sm" ? "compact" : "default")

  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "group/select-trigger flex w-fit cursor-pointer items-center justify-between border border-border bg-transparent whitespace-nowrap text-foreground outline-none select-none",
        "transition-[color,background-color,border-color,box-shadow,opacity] duration-80",
        "hover:bg-hover data-popup-open:bg-active",
        "focus-visible:ring-1 focus-visible:ring-(--focus-ring)",
        "disabled:pointer-events-none disabled:opacity-50",
        "aria-invalid:border-destructive/50 aria-invalid:ring-1 aria-invalid:ring-destructive/40",
        "data-placeholder:text-muted-foreground",
        "*:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "[&>svg]:text-muted-foreground [&>svg]:transition-colors [&>svg]:duration-80 hover:[&>svg]:text-foreground",
        sizeClasses.control,
        sizeClasses.text,
        sizeClasses.gap,
        size === "sm" ? "pr-2 pl-2.5" : "pr-2.5 pl-3",
        shape.input,
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon render={<IconDisclosure className="pointer-events-none" />} />
    </SelectPrimitive.Trigger>
  )
}

function useSelectContext() {
  const context = React.useContext(SelectContext)
  if (!context) throw new Error("Select parts must be inside <Select>")
  return context
}

function SelectContent({
  className,
  children,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  alignOffset = 0,
  alignItemWithTrigger = false,
  onKeyDownCapture,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  onClick,
  onFocus,
  onBlur,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
  >) {
  const { open, actionsRef, selection } = useSelectContext()
  const shape = usePopupShape()
  const level = Math.min(useSurface() + POPUP_OFFSET, 8)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const hover = useFluidHover(containerRef, { isItemDisabled: isDisabledRow })
  const { activeStore, setActiveIndex, itemRects, isMeasured, handlers, registerItem, remeasure } =
    hover
  const [focusedIndex, setFocusedIndex] = React.useState<number | null>(null)
  const [checkedIndex, setCheckedIndex] = React.useState<number | undefined>(undefined)
  const { keyboardNavRef, trackKeyboardNav } = useKeyboardNavGate(open)

  React.useEffect(() => {
    if (open) remeasure()
  }, [open, remeasure])

  React.useEffect(() => {
    if (!open) return
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        const selected = containerRef.current?.querySelector<HTMLElement>(
          "[data-fluid-hover-index][data-selected]",
        )
        const index = selected?.getAttribute("data-fluid-hover-index")
        setCheckedIndex(index == null ? undefined : Number(index))
      })
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [open, selection])

  const [overlaysOpen, setOverlaysOpen] = React.useState(open)
  if (overlaysOpen !== open) {
    setOverlaysOpen(open)
    if (!open) {
      setCheckedIndex(undefined)
      setActiveIndex(null)
      setFocusedIndex(null)
    }
  }

  const checkedRect = isMeasured && checkedIndex != null ? itemRects[checkedIndex] : null
  const focusRect = isMeasured && focusedIndex !== null ? itemRects[focusedIndex] : null
  const contentContext = React.useMemo(
    () => ({ registerItem, activeStore }),
    [registerItem, activeStore],
  )

  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        className="isolate z-[var(--z-popover,60)] outline-none"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          data-align-trigger={alignItemWithTrigger}
          className={cn(
            "relative isolate flex max-h-[min(300px,var(--available-height))] min-w-[max(var(--anchor-width),8rem)] flex-col overflow-hidden text-foreground outline-none select-none",
            popupMotionClass,
            surfaceClasses(level, POPUP_SHADOW),
            shape.container,
            className,
          )}
          onKeyDownCapture={(event) => {
            trackKeyboardNav(event)
            onKeyDownCapture?.(event)
          }}
          onMouseEnter={(event) => {
            handlers.onMouseEnter()
            setFocusedIndex(null)
            onMouseEnter?.(event)
          }}
          onMouseMove={(event) => {
            handlers.onMouseMove(event)
            onMouseMove?.(event)
          }}
          onMouseLeave={(event) => {
            handlers.onMouseLeave()
            onMouseLeave?.(event)
          }}
          onClick={(event) => {
            handlers.onClick(event)
            onClick?.(event)
          }}
          onFocus={(event) => {
            const target = event.target
            const row =
              target instanceof HTMLElement ? target.closest("[data-fluid-hover-index]") : null
            const indexAttr = row?.getAttribute("data-fluid-hover-index")
            if (target instanceof HTMLElement && indexAttr != null) {
              const index = Number(indexAttr)
              setActiveIndex(index)
              setFocusedIndex(
                keyboardNavRef.current && target.matches(":focus-visible") ? index : null,
              )
            }
            onFocus?.(event)
          }}
          onBlur={(event) => {
            const next = event.relatedTarget
            if (!(next instanceof Node && event.currentTarget.contains(next))) {
              setFocusedIndex(null)
              setActiveIndex(null)
            }
            onBlur?.(event)
          }}
          {...props}
          render={(popupProps, state) => {
            const exiting = state.transitionStatus === "ending"
            const hidden = alignItemWithTrigger
              ? { opacity: 0 }
              : { opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }
            const shown = alignItemWithTrigger ? { opacity: 1 } : { opacity: 1, y: 0, scaleY: 1 }
            return (
              <motion.div
                {...motionSafeProps(popupProps)}
                initial={hidden}
                animate={exiting ? hidden : shown}
                transition={exiting ? spring.fast.exit : spring.fast}
                onAnimationComplete={() => {
                  if (exiting) actionsRef.current?.unmount()
                }}
              />
            )
          }}
        >
          <SurfaceProvider value={level}>
            <SelectScrollUpButton />
            <SelectContentContext.Provider value={contentContext}>
              <SelectPrimitive.List
                ref={containerRef}
                data-slot="select-list"
                className="relative flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1"
              >
                {open && (
                  <AnimatePresence>
                    {checkedRect && (
                      <motion.div
                        aria-hidden
                        className={cn("pointer-events-none absolute bg-active", shape.bg)}
                        initial={false}
                        animate={{
                          top: checkedRect.top,
                          left: checkedRect.left,
                          width: checkedRect.width,
                          height: checkedRect.height,
                          opacity: 1,
                        }}
                        exit={{ opacity: 0, transition: spring.moderate.exit }}
                        transition={{ ...spring.moderate, opacity: { duration: 0.08 } }}
                      />
                    )}
                  </AnimatePresence>
                )}
                <FluidHoverHighlight hover={hover} hidden={!open} className={shape.bg} />
                {open && (
                  <AnimatePresence>
                    {focusRect && (
                      <motion.div
                        aria-hidden
                        className={cn(
                          "pointer-events-none absolute z-20 border border-(--focus-ring)",
                          shape.focusRing,
                        )}
                        initial={false}
                        animate={{
                          left: focusRect.left - 2,
                          top: focusRect.top - 2,
                          width: focusRect.width + 4,
                          height: focusRect.height + 4,
                        }}
                        exit={{ opacity: 0, transition: spring.fast.exit }}
                        transition={{ ...spring.fast, opacity: { duration: 0.08 } }}
                      />
                    )}
                  </AnimatePresence>
                )}
                {children}
              </SelectPrimitive.List>
            </SelectContentContext.Provider>
            <SelectScrollDownButton />
          </SurfaceProvider>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({ className, ...props }: SelectPrimitive.GroupLabel.Props) {
  const compact = useSize().variant === "compact"
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn(
        "shrink-0 px-2 py-1.5 text-muted-foreground",
        typeClass("caption", compact ? "compact" : "default"),
        className,
      )}
      {...props}
    />
  )
}

function useListIndex(ref: React.RefObject<HTMLElement | null>) {
  const [index, setIndex] = React.useState<number | undefined>(undefined)
  React.useLayoutEffect(() => {
    const element = ref.current
    const list = element?.closest("[data-slot=select-list]")
    if (!element || !list) return
    const next = Array.from(list.querySelectorAll("[data-slot=select-item]")).indexOf(element)
    setIndex((current) => (current === next ? current : next))
  })
  return index
}

function SelectCheck({ selected, size }: { selected: boolean; size: number }) {
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center", size < 16 ? "size-3.5" : "size-4")}
    >
      <AnimatePresence initial={false}>
        {selected && (
          <motion.svg
            key="check"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-foreground"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 1 }}
          >
            <motion.path
              d="M4 12L9 17L20 6"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1, transition: { duration: 0.08, ease: "easeOut" } }}
              exit={{ pathLength: 0, transition: { duration: 0.04, ease: "easeIn" } }}
            />
          </motion.svg>
        )}
      </AnimatePresence>
    </span>
  )
}

function SelectItem({ className, children, ...props }: SelectPrimitive.Item.Props) {
  const content = React.useContext(SelectContentContext)
  const ref = React.useRef<HTMLDivElement>(null)
  const index = useListIndex(ref)
  useRegisterFluidHoverItem(content?.registerItem, index, ref)
  const shape = usePopupShape()
  const sizeClasses = useSize()

  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      data-pxi
      data-fluid-hover-index={index}
      className={cn(
        "relative z-10 flex w-full shrink-0 cursor-pointer items-center text-muted-foreground outline-none select-none",
        "transition-[color] duration-80 data-highlighted:text-foreground data-selected:text-foreground",
        "data-disabled:pointer-events-none data-disabled:opacity-50",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        sizeClasses.control,
        sizeClasses.gap,
        sizeClasses.itemPx,
        sizeClasses.text,
        shape.item,
        className,
      )}
      {...props}
      ref={ref}
      render={(itemProps, state) => (
        <div {...itemProps}>
          {itemProps.children}
          <SelectCheck selected={state.selected} size={sizeClasses.icon} />
        </div>
      )}
    >
      <SelectPrimitive.ItemText className="flex min-w-0 flex-1 items-center gap-2 truncate whitespace-nowrap">
        {children}
      </SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({ className, ...props }: SelectPrimitive.Separator.Props) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-1 my-1 h-px shrink-0 bg-border", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        "top-0 z-30 flex w-full cursor-default items-center justify-center bg-inherit py-1 text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <IconChevronUp />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        "bottom-0 z-30 flex w-full cursor-default items-center justify-center bg-inherit py-1 text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <IconDisclosure />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
