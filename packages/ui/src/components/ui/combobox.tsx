"use client"

import * as React from "react"
import { Combobox as ComboboxPrimitive } from "@base-ui/react"
import { AnimatePresence, motion } from "motion/react"

import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import { useFluidHover } from "../fluid/hooks/use-fluid-hover"
import {
  SelectionBackgrounds,
  useMergeSplitBlocks,
  useSelectionRuns,
} from "../fluid/hooks/use-merge-split"
import { useIcons } from "../fluid/lib/icon-context"
import { isDisabledRow, popupMotionClass } from "../fluid/lib/popup"
import { usePopupShape, useShape } from "../fluid/lib/shape-context"
import { useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { surfaceClasses } from "../fluid/lib/surface-classes"
import { SurfaceProvider, useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "./input-group"
import { motionSafeProps, usePopupExit, type PopupActions } from "./popup-exit"

type ComboboxHighlight = { reason: ComboboxPrimitive.Root.HighlightEventReason } | null

const ComboboxExitContext = React.createContext<React.RefObject<PopupActions | null> | null>(null)
const ComboboxHighlightContext = React.createContext<ComboboxHighlight>(null)
const ComboboxMultipleContext = React.createContext(false)

function Combobox<Value, Multiple extends boolean | undefined = false, Item = Value>({
  open,
  defaultOpen,
  onOpenChange,
  actionsRef,
  onItemHighlighted,
  ...props
}: ComboboxPrimitive.Root.Props<Value, Multiple, Item>) {
  const exit = usePopupExit({
    open,
    defaultOpen,
    onOpenChange,
    actionsRef,
    tier: spring.fast,
  })
  const [highlight, setHighlight] = React.useState<ComboboxHighlight>(null)

  return (
    <ComboboxExitContext.Provider value={exit.actionsRef}>
      <ComboboxHighlightContext.Provider value={highlight}>
        <ComboboxMultipleContext.Provider value={!!props.multiple}>
          <ComboboxPrimitive.Root<Value, Multiple, Item>
            {...props}
            open={exit.rootOpen}
            onOpenChange={exit.onOpenChange}
            actionsRef={exit.actionsRef}
            onItemHighlighted={(value, details) => {
              setHighlight(value === undefined ? null : { reason: details.reason })
              onItemHighlighted?.(value, details)
            }}
          />
        </ComboboxMultipleContext.Provider>
      </ComboboxHighlightContext.Provider>
    </ComboboxExitContext.Provider>
  )
}

function ComboboxValue({ ...props }: ComboboxPrimitive.Value.Props) {
  return <ComboboxPrimitive.Value data-slot="combobox-value" {...props} />
}

function ComboboxTrigger({ className, children, ...props }: ComboboxPrimitive.Trigger.Props) {
  const icons = useIcons()
  const Chevron = icons["chevron-down"]
  const sizeClasses = useSize()

  return (
    <ComboboxPrimitive.Trigger
      data-slot="combobox-trigger"
      className={cn("[&_svg:not([class*='size-'])]:size-4", className)}
      {...props}
    >
      {children}
      <Chevron
        size={sizeClasses.icon}
        strokeWidth={1.5}
        className="pointer-events-none shrink-0 text-muted-foreground"
      />
    </ComboboxPrimitive.Trigger>
  )
}

function ComboboxClear({ className, ...props }: ComboboxPrimitive.Clear.Props) {
  const icons = useIcons()
  const Cross = icons.x
  const sizeClasses = useSize()

  return (
    <ComboboxPrimitive.Clear
      data-slot="combobox-clear"
      aria-label="Clear"
      render={<InputGroupButton variant="ghost" size="icon-xs" />}
      className={cn(className)}
      {...props}
    >
      <Cross size={sizeClasses.icon - 2} strokeWidth={1.5} className="pointer-events-none" />
    </ComboboxPrimitive.Clear>
  )
}

function ComboboxInput({
  className,
  children,
  disabled = false,
  showTrigger = true,
  showClear = false,
  triggerLabel = "Show options",
  clearLabel = "Clear",
  ...props
}: ComboboxPrimitive.Input.Props & {
  showTrigger?: boolean
  showClear?: boolean
  triggerLabel?: string
  clearLabel?: string
}) {
  return (
    <ComboboxPrimitive.InputGroup
      data-slot="combobox-input-group"
      render={<InputGroup className={cn("w-auto", className)} />}
    >
      <ComboboxPrimitive.Input render={<InputGroupInput disabled={disabled} />} {...props} />
      <InputGroupAddon align="inline-end">
        {showTrigger && (
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            render={<ComboboxTrigger />}
            data-slot="input-group-button"
            className="group-has-data-[slot=combobox-clear]/input-group:hidden"
            disabled={disabled}
            aria-label={triggerLabel}
          />
        )}
        {showClear && <ComboboxClear disabled={disabled} aria-label={clearLabel} />}
      </InputGroupAddon>
      {children}
    </ComboboxPrimitive.InputGroup>
  )
}

function ComboboxContent({
  className,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  alignOffset = 0,
  anchor,
  children,
  ...props
}: ComboboxPrimitive.Popup.Props &
  Pick<
    ComboboxPrimitive.Positioner.Props,
    "side" | "align" | "sideOffset" | "alignOffset" | "anchor"
  >) {
  const actionsRef = React.useContext(ComboboxExitContext)
  const shape = usePopupShape()
  const level = Math.min(useSurface() + 2, 8)

  return (
    <ComboboxPrimitive.Portal>
      <ComboboxPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        anchor={anchor}
        className="isolate z-[var(--z-popover,60)] outline-none"
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          data-chips={!!anchor}
          className={cn(
            "group/combobox-content relative flex max-h-[min(20rem,var(--available-height))] w-(--anchor-width) max-w-(--available-width) min-w-(--anchor-width) flex-col overflow-hidden text-foreground outline-none select-none data-closed:pointer-events-none",
            "*:data-[slot=combobox-input-group]:m-1 *:data-[slot=combobox-input-group]:mb-0 *:data-[slot=combobox-input-group]:shrink-0",
            popupMotionClass,
            surfaceClasses(level, 3),
            shape.container,
            className,
          )}
          {...props}
          render={(popupProps, state) => {
            const rest = motionSafeProps(popupProps)
            return (
              <motion.div
                {...rest}
                initial={{ opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }}
                animate={
                  state.open
                    ? { opacity: 1, y: 0, scaleY: 1 }
                    : { opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }
                }
                transition={state.open ? spring.fast : spring.fast.exit}
                onAnimationComplete={() => {
                  if (!state.open) actionsRef?.current?.unmount()
                }}
              />
            )
          }}
        >
          <SurfaceProvider value={level}>{children}</SurfaceProvider>
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  )
}

const ROW_SELECTOR = "[data-slot=combobox-item]"
const INDEX_ATTR = "data-fluid-hover-index"

function sameIndices(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

function ComboboxList({ className, children, ...props }: ComboboxPrimitive.List.Props) {
  const multiple = React.useContext(ComboboxMultipleContext)
  const highlight = React.useContext(ComboboxHighlightContext)
  const shape = usePopupShape()
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const hover = useFluidHover(containerRef, { isItemDisabled: isDisabledRow })
  const { setActiveIndex, itemRects, isMeasured, handlers, registerItem } = hover
  const registeredRef = React.useRef(new Map<number, HTMLElement>())
  const [checkedIndices, setCheckedIndices] = React.useState<number[]>([])
  const [reflow, setReflow] = React.useState(false)
  const pointerInside = React.useRef(false)

  React.useLayoutEffect(() => {
    const list = containerRef.current
    if (!list) return
    const registered = registeredRef.current
    let frame = 0
    let initial = true
    const sync = () => {
      const rows = Array.from(list.querySelectorAll<HTMLElement>(ROW_SELECTOR))
      let changed = rows.length !== registered.size
      rows.forEach((row, index) => {
        if (registered.get(index) === row) return
        changed = true
        registered.set(index, row)
        row.setAttribute(INDEX_ATTR, String(index))
        registerItem(index, row)
      })
      for (const index of Array.from(registered.keys())) {
        if (index < rows.length) continue
        registered.delete(index)
        registerItem(index, null)
      }
      const checked = rows.flatMap((row, index) =>
        row.hasAttribute("data-selected") ? [index] : [],
      )
      setCheckedIndices((current) => (sameIndices(current, checked) ? current : checked))
      if (changed && !initial) {
        setReflow(true)
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setReflow(false))
        })
      }
    }
    sync()
    initial = false
    const observer = new MutationObserver(sync)
    observer.observe(list, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-selected"],
    })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      for (const index of registered.keys()) registerItem(index, null)
      registered.clear()
    }
  }, [registerItem])

  React.useEffect(() => {
    if (pointerInside.current && (!highlight || highlight.reason === "none")) return
    if (!highlight) {
      setActiveIndex(null)
      return
    }
    if (highlight.reason === "pointer") return
    const frame = requestAnimationFrame(() => {
      const row = containerRef.current?.querySelector(`${ROW_SELECTOR}[data-highlighted]`)
      const index = row?.getAttribute(INDEX_ATTR)
      if (index != null) setActiveIndex(Number(index))
    })
    return () => cancelAnimationFrame(frame)
  }, [highlight, setActiveIndex])

  const firstChecked = checkedIndices[0]
  const checkedRect =
    isMeasured && !multiple && firstChecked !== undefined ? (itemRects[firstChecked] ?? null) : null
  const runs = useSelectionRuns(multiple ? checkedIndices : [])
  const blocks = useMergeSplitBlocks(runs, isMeasured ? itemRects : [], shape.bgRadius)

  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      ref={containerRef}
      onMouseEnter={() => {
        pointerInside.current = true
        handlers.onMouseEnter()
      }}
      onMouseMove={(event) => {
        pointerInside.current = true
        handlers.onMouseMove(event)
      }}
      onMouseLeave={() => {
        pointerInside.current = false
        handlers.onMouseLeave()
      }}
      onClick={handlers.onClick}
      className={cn(
        "relative isolate flex min-h-0 flex-1 scroll-py-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-1 outline-none data-empty:p-0",
        className,
      )}
      {...props}
    >
      {multiple ? (
        <SelectionBackgrounds
          blocks={reflow ? blocks.map((block) => ({ ...block, instant: true })) : blocks}
        />
      ) : (
        <AnimatePresence>
          {checkedRect && (
            <motion.div
              key="checked"
              aria-hidden
              data-slot="combobox-selected-background"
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
              transition={
                reflow ? { duration: 0 } : { ...spring.moderate, opacity: { duration: 0.08 } }
              }
            />
          )}
        </AnimatePresence>
      )}
      <FluidHoverHighlight
        hover={hover}
        className={shape.bg}
        transition={reflow ? false : undefined}
      />
      {typeof children === "function" ? (
        <ComboboxPrimitive.Collection>{children}</ComboboxPrimitive.Collection>
      ) : (
        children
      )}
    </ComboboxPrimitive.List>
  )
}

function ComboboxItem({ className, children, ...props }: ComboboxPrimitive.Item.Props) {
  const shape = usePopupShape()
  const sizeClasses = useSize()
  const compact = sizeClasses.variant === "compact"

  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      data-pxi
      className={cn(
        "relative z-10 flex w-full shrink-0 cursor-pointer items-center outline-none select-none",
        sizeClasses.control,
        sizeClasses.gap,
        sizeClasses.itemPx,
        sizeClasses.text,
        shape.item,
        "text-muted-foreground transition-[color] duration-80 data-highlighted:text-foreground data-[selected]:text-foreground data-[fluid-hover-active]:text-foreground",
        "data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {children}
      <ComboboxPrimitive.ItemIndicator
        keepMounted
        render={(indicatorProps, state) => (
          <span
            {...indicatorProps}
            aria-hidden
            className={cn(
              "ml-auto flex shrink-0 items-center justify-center",
              compact ? "size-3.5" : "size-4",
            )}
          >
            <AnimatePresence initial={false}>
              {state.selected && (
                <motion.svg
                  key="check"
                  width={sizeClasses.icon}
                  height={sizeClasses.icon}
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
        )}
      />
    </ComboboxPrimitive.Item>
  )
}

function ComboboxGroup({ className, ...props }: ComboboxPrimitive.Group.Props) {
  return (
    <ComboboxPrimitive.Group
      data-slot="combobox-group"
      className={cn("flex flex-col gap-0.5", className)}
      {...props}
    />
  )
}

function ComboboxLabel({ className, ...props }: ComboboxPrimitive.GroupLabel.Props) {
  const sizeClasses = useSize()

  return (
    <ComboboxPrimitive.GroupLabel
      data-slot="combobox-label"
      className={cn(
        "text-muted-foreground",
        sizeClasses.itemPx,
        "pt-2 pb-1 text-caption",
        className,
      )}
      {...props}
    />
  )
}

function ComboboxCollection({ ...props }: ComboboxPrimitive.Collection.Props) {
  return <ComboboxPrimitive.Collection data-slot="combobox-collection" {...props} />
}

function ComboboxEmpty({ className, ...props }: ComboboxPrimitive.Empty.Props) {
  const sizeClasses = useSize()

  return (
    <ComboboxPrimitive.Empty
      data-slot="combobox-empty"
      className={cn(
        "my-auto px-3 text-center text-muted-foreground [&:not(:empty)]:py-6",
        sizeClasses.text,
        className,
      )}
      {...props}
    />
  )
}

function ComboboxSeparator({ className, ...props }: ComboboxPrimitive.Separator.Props) {
  return (
    <ComboboxPrimitive.Separator
      data-slot="combobox-separator"
      className={cn("-mx-1 my-1 h-px shrink-0 bg-border", className)}
      {...props}
    />
  )
}

const ComboboxChipsMountedContext = React.createContext<React.RefObject<boolean> | null>(null)

function ComboboxChips({
  className,
  ...props
}: React.ComponentPropsWithRef<typeof ComboboxPrimitive.Chips> & ComboboxPrimitive.Chips.Props) {
  const shape = useShape()
  const sizeClasses = useSize()
  const compact = sizeClasses.variant === "compact"
  const mountedRef = React.useRef(false)
  React.useEffect(() => {
    mountedRef.current = true
  }, [])

  return (
    <ComboboxChipsMountedContext.Provider value={mountedRef}>
      <ComboboxPrimitive.Chips
        data-slot="combobox-chips"
        className={cn(
          "group flex cursor-text flex-wrap items-center gap-1 bg-transparent text-foreground ring-1 ring-border",
          "transition-[color,background-color,border-radius,box-shadow,opacity] duration-80",
          "hover:bg-muted/50 focus-within:bg-card",
          "has-aria-invalid:ring-destructive/50",
          "has-disabled:pointer-events-none has-disabled:opacity-50",
          compact ? "min-h-7 px-2 py-1" : "min-h-9 px-2.5 py-1.5",
          "has-data-[slot=combobox-chip]:pl-1.5",
          sizeClasses.text,
          shape.input,
          className,
        )}
        {...props}
      />
    </ComboboxChipsMountedContext.Provider>
  )
}

const chipRadius = { pill: "rounded-full", rounded: "rounded-md", sharp: "rounded-[1px]" }
const chipRemoveRadius = { pill: "rounded-full", rounded: "rounded", sharp: "rounded-[1px]" }

function ComboboxChip({
  className,
  children,
  showRemove = true,
  removeLabel = "Remove",
  ...props
}: ComboboxPrimitive.Chip.Props & {
  showRemove?: boolean
  removeLabel?: string
}) {
  const icons = useIcons()
  const Cross = icons.x
  const shape = useShape()
  const sizeClasses = useSize()
  const compact = sizeClasses.variant === "compact"
  const mountedRef = React.useContext(ComboboxChipsMountedContext)
  const [animateIn] = React.useState(() => mountedRef?.current ?? false)

  return (
    <ComboboxPrimitive.Chip
      data-slot="combobox-chip"
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-0.5 bg-hover pl-2 text-foreground outline-none",
        "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
        "has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50",
        showRemove ? "pr-0.5" : "pr-2",
        compact ? "h-5 text-caption" : "h-6 text-caption",
        chipRadius[shape.variant],
        className,
      )}
      render={
        <motion.div
          initial={animateIn ? { opacity: 0, scale: 0.9 } : false}
          animate={{ opacity: 1, scale: 1 }}
          transition={spring.fast}
          style={{ originX: 0 }}
        />
      }
      {...props}
    >
      <span className="truncate">{children}</span>
      {showRemove && (
        <ComboboxPrimitive.ChipRemove
          data-slot="combobox-chip-remove"
          aria-label={removeLabel}
          className={cn(
            "relative flex shrink-0 items-center justify-center text-muted-foreground outline-none transition-[color,background-color] duration-80 before:absolute before:-inset-0.5 hover:bg-active hover:text-foreground focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
            chipRemoveRadius[shape.variant],
            compact ? "size-4" : "size-5",
          )}
        >
          <Cross size={compact ? 10 : 12} strokeWidth={2} className="pointer-events-none" />
        </ComboboxPrimitive.ChipRemove>
      )}
    </ComboboxPrimitive.Chip>
  )
}

function ComboboxChipsInput({ className, ...props }: ComboboxPrimitive.Input.Props) {
  const sizeClasses = useSize()
  const compact = sizeClasses.variant === "compact"

  return (
    <ComboboxPrimitive.Input
      data-slot="combobox-chip-input"
      className={cn(
        "min-w-16 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
        sizeClasses.field,
        compact ? "h-5 leading-5" : "h-6 leading-6",
        className,
      )}
      {...props}
    />
  )
}

function useComboboxAnchor() {
  return React.useRef<HTMLDivElement | null>(null)
}

export {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxGroup,
  ComboboxLabel,
  ComboboxCollection,
  ComboboxEmpty,
  ComboboxSeparator,
  ComboboxChips,
  ComboboxChip,
  ComboboxChipsInput,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
}
