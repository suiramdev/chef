"use client"

import * as React from "react"
import { Menu as MenuPrimitive } from "@base-ui/react/menu"
import { useDirection } from "@base-ui/react/direction-provider"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { cn } from "../fluid/lib/utils"
import { spring } from "../fluid/lib/springs"
import { usePopupShape } from "../fluid/lib/shape-context"
import { SizeProvider, useSize, type SizeVariant } from "../fluid/lib/size-context"
import { Elevated } from "../fluid/lib/elevated"
import { popupMotionClass, isDisabledRow } from "../fluid/lib/popup"
import { KeyCaps } from "../fluid/lib/key-cap"
import { useIcons } from "../fluid/lib/icon-context"
import { useFluidHover, isOwnEvent, type ItemRect } from "../fluid/hooks/use-fluid-hover"
import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import { usePopupExit, type PopupActions } from "./popup-exit"

interface MenuExitValue {
  open: boolean
  actionsRef: React.RefObject<PopupActions | null>
  sub: boolean
}

const MenuExitContext = React.createContext<MenuExitValue | null>(null)

function MenuExitProvider({
  open,
  actionsRef,
  sub,
  size,
  children,
}: MenuExitValue & { size?: SizeVariant; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ open, actionsRef, sub }), [open, actionsRef, sub])
  const provided = <MenuExitContext.Provider value={value}>{children}</MenuExitContext.Provider>
  return size ? <SizeProvider size={size}>{provided}</SizeProvider> : provided
}

type ClassName<S> = string | ((state: S) => string | undefined) | undefined

function mergeClass<S>(base: string, className: ClassName<S>) {
  if (typeof className === "function") return (state: S) => cn(base, className(state))
  return cn(base, className)
}

const INDEX_ATTR = "data-fluid-hover-index"
const ROW_SELECTOR = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]'

interface SelectedRow {
  key: number
  index: number
}

function sameSelection(a: SelectedRow[], b: SelectedRow[]) {
  return (
    a.length === b.length && a.every((row, i) => row.key === b[i]?.key && row.index === b[i]?.index)
  )
}

function readSelection(rows: HTMLElement[]): SelectedRow[] {
  const selected: SelectedRow[] = []
  rows.forEach((row, index) => {
    if (row.getAttribute("role") !== "menuitemradio") return
    if (row.getAttribute("aria-checked") !== "true") return
    const group = row.closest('[role="group"]')
    const first = group
      ? rows.findIndex((r) => r.getAttribute("role") === "menuitemradio" && group.contains(r))
      : index
    selected.push({ key: first, index })
  })
  return selected
}

function useMenuRows(
  container: HTMLElement | null,
  registerItem: (index: number, element: HTMLElement | null) => void,
) {
  const [selected, setSelected] = React.useState<SelectedRow[]>([])
  React.useLayoutEffect(() => {
    if (!container) return
    let rows: HTMLElement[] = []
    const sync = () => {
      const next = Array.from(container.querySelectorAll<HTMLElement>(ROW_SELECTOR))
      const unchanged = next.length === rows.length && next.every((row, i) => row === rows[i])
      if (!unchanged) {
        rows.forEach((row, i) => {
          if (next[i] !== row) registerItem(i, null)
        })
        next.forEach((row, i) => {
          row.setAttribute(INDEX_ATTR, String(i))
          if (rows[i] !== row) registerItem(i, row)
        })
        rows = next
      }
      const nextSelected = readSelection(next)
      setSelected((prev) => (sameSelection(prev, nextSelected) ? prev : nextSelected))
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-checked"],
    })
    return () => {
      observer.disconnect()
      rows.forEach((_, i) => registerItem(i, null))
    }
  }, [container, registerItem])
  return selected
}

function SelectedBackground({
  rect,
  className,
}: {
  rect: ItemRect | undefined
  className: string
}) {
  return (
    <AnimatePresence>
      {rect && (
        <motion.div
          aria-hidden="true"
          data-slot="menu-selected-background"
          className={cn("pointer-events-none absolute bg-active", className)}
          initial={false}
          animate={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            opacity: 1,
          }}
          exit={{ opacity: 0, transition: spring.moderate.exit }}
          transition={{ ...spring.moderate, opacity: { duration: 0.08 } }}
        />
      )}
    </AnimatePresence>
  )
}

function heldRowIndex(container: HTMLElement | null) {
  const held = container?.querySelector(`[data-popup-open][${INDEX_ATTR}]`)
  const index = held?.getAttribute(INDEX_ATTR)
  return index == null ? null : Number(index)
}

type MenuPopupProps = MenuPrimitive.Popup.Props

function MenuSurface({ slot, className, children, ...props }: MenuPopupProps & { slot: string }) {
  const shape = usePopupShape()
  const exit = React.useContext(MenuExitContext)
  const open = exit?.open ?? true
  const sub = exit?.sub ?? false
  const actionsRef = exit?.actionsRef
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const [container, setContainer] = React.useState<HTMLDivElement | null>(null)
  const setRef = React.useCallback((node: HTMLDivElement | null) => {
    containerRef.current = node
    setContainer(node)
  }, [])
  const hover = useFluidHover(containerRef, { isItemDisabled: isDisabledRow })
  const { setActiveIndex, itemRects, handlers, registerItem, remeasure } = hover
  const selected = useMenuRows(container, registerItem)

  React.useEffect(() => {
    if (open) remeasure()
  }, [open, remeasure])

  const surface = (
    <Elevated
      offset={2}
      shadowLevel={3}
      onMouseEnter={(e) => {
        if (!isOwnEvent(e) || heldRowIndex(containerRef.current) !== null) return
        handlers.onMouseEnter()
      }}
      onMouseMove={(e) => {
        if (!isOwnEvent(e)) return
        const held = heldRowIndex(containerRef.current)
        if (held !== null) {
          setActiveIndex(held)
          return
        }
        handlers.onMouseMove(e)
      }}
      onMouseLeave={(e) => {
        if (!isOwnEvent(e) || heldRowIndex(containerRef.current) !== null) return
        handlers.onMouseLeave()
      }}
      onClick={handlers.onClick}
      onFocus={(e) => {
        if (!isOwnEvent(e)) return
        const row = e.target instanceof Element ? e.target.closest(`[${INDEX_ATTR}]`) : null
        const index = row?.getAttribute(INDEX_ATTR)
        if (index != null) setActiveIndex(Number(index))
      }}
      onBlur={(e) => {
        if (!isOwnEvent(e)) return
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
        if (heldRowIndex(containerRef.current) !== null) return
        setActiveIndex(null)
      }}
    />
  )

  return (
    <motion.div
      className={popupMotionClass}
      initial={{ opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }}
      animate={
        open
          ? { opacity: 1, y: 0, scaleY: 1 }
          : { opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }
      }
      transition={open ? spring.fast : spring.fast.exit}
      onAnimationComplete={() => {
        if (!open) actionsRef?.current?.unmount()
      }}
    >
      <MenuPrimitive.Popup
        data-slot={slot}
        ref={setRef}
        render={surface}
        className={mergeClass(
          cn(
            "relative flex max-h-[min(480px,var(--available-height))] max-w-(--available-width) flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain p-1 text-foreground outline-none select-none",
            sub ? "w-max min-w-32" : "w-max min-w-[max(8rem,var(--anchor-width))]",
            shape.container,
          ),
          className,
        )}
        {...props}
      >
        {selected.map((row) => (
          <SelectedBackground key={row.key} rect={itemRects[row.index]} className={shape.bg} />
        ))}
        <FluidHoverHighlight hover={hover} className={shape.bg} />
        {children}
      </MenuPrimitive.Popup>
    </motion.div>
  )
}

type MenuContentProps = MenuPopupProps &
  Pick<MenuPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset" | "anchor">

function MenuContent({
  slot,
  align,
  alignOffset,
  side,
  sideOffset,
  anchor,
  ...props
}: MenuContentProps & { slot: string }) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="isolate z-[var(--z-popover,60)] outline-none"
        anchor={anchor}
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuSurface slot={slot} {...props} />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

const SUBMENU_SIDE_OFFSET = 6
const SUBMENU_ALIGN_OFFSET = -4

function MenuSubContent({
  side,
  align = "start",
  sideOffset = SUBMENU_SIDE_OFFSET,
  alignOffset = SUBMENU_ALIGN_OFFSET,
  ...props
}: MenuContentProps & { slot: string }) {
  const direction = useDirection()
  return (
    <MenuContent
      side={side ?? (direction === "rtl" ? "left" : "right")}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      {...props}
    />
  )
}

function MenuSub({
  slot,
  open: openProp,
  defaultOpen,
  onOpenChange,
  actionsRef: actionsRefProp,
  ...props
}: MenuPrimitive.SubmenuRoot.Props & { slot: string }) {
  const exit = usePopupExit({
    open: openProp,
    defaultOpen,
    onOpenChange,
    actionsRef: actionsRefProp,
    tier: spring.fast,
  })
  return (
    <MenuExitProvider open={exit.open} actionsRef={exit.actionsRef} sub>
      <MenuPrimitive.SubmenuRoot
        data-slot={slot}
        {...props}
        open={exit.rootOpen}
        onOpenChange={exit.onOpenChange}
        actionsRef={exit.actionsRef}
      />
    </MenuExitProvider>
  )
}

function useRowClass() {
  const size = useSize()
  const shape = usePopupShape()
  const compact = size.variant === "compact"
  return cn(
    "relative z-10 flex shrink-0 cursor-pointer items-center whitespace-nowrap text-muted-foreground outline-none select-none transition-[color] duration-80",
    size.control,
    size.gap,
    size.itemPx,
    size.text,
    shape.item,
    compact ? "data-inset:pl-6" : "data-inset:pl-8",
    "data-highlighted:text-foreground data-fluid-hover-active:text-foreground data-popup-open:text-foreground",
    "data-checked:font-[550] data-checked:text-foreground",
    "data-[variant=destructive]:text-destructive/80 data-[variant=destructive]:data-highlighted:text-destructive data-[variant=destructive]:data-fluid-hover-active:text-destructive",
    "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)] focus-visible:ring-inset",
    "data-disabled:pointer-events-none data-disabled:opacity-50",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0",
    compact ? "[&_svg:not([class*='size-'])]:size-3.5" : "[&_svg:not([class*='size-'])]:size-4",
  )
}

function MenuCheck({ checked }: { checked: boolean }) {
  const size = useSize()
  const reduceMotion = useReducedMotion() ?? false
  return (
    <AnimatePresence initial={false}>
      {checked && (
        <motion.svg
          key="check"
          width={size.icon}
          height={size.icon}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn("shrink-0 text-foreground", size.icon === 16 ? "size-4" : "size-3.5")}
          exit={{ opacity: 1 }}
        >
          <motion.path
            d="M4 12L9 17L20 6"
            initial={reduceMotion ? false : { pathLength: 0 }}
            animate={{ pathLength: 1, transition: { duration: 0.08, ease: "easeOut" } }}
            exit={
              reduceMotion
                ? { opacity: 0, transition: { duration: 0 } }
                : { pathLength: 0, transition: { duration: 0.04, ease: "easeIn" } }
            }
          />
        </motion.svg>
      )}
    </AnimatePresence>
  )
}

function MenuItemRow({
  slot,
  className,
  inset,
  variant = "default",
  ...props
}: MenuPrimitive.Item.Props & {
  slot: string
  inset?: boolean
  variant?: "default" | "destructive"
}) {
  const rowClass = useRowClass()
  return (
    <MenuPrimitive.Item
      data-slot={slot}
      data-pxi
      data-inset={inset}
      data-variant={variant}
      className={mergeClass(rowClass, className)}
      {...props}
    />
  )
}

function MenuCheckboxRow({
  slot,
  className,
  children,
  inset,
  ...props
}: MenuPrimitive.CheckboxItem.Props & { slot: string; inset?: boolean }) {
  const rowClass = useRowClass()
  return (
    <MenuPrimitive.CheckboxItem
      data-slot={slot}
      data-pxi
      data-inset={inset}
      className={mergeClass(rowClass, className)}
      {...props}
    >
      {children}
      <MenuPrimitive.CheckboxItemIndicator
        keepMounted
        render={(indicatorProps, state) => (
          <span
            {...indicatorProps}
            data-slot={`${slot}-indicator`}
            className="pointer-events-none ml-auto flex shrink-0 items-center justify-center"
          >
            <MenuCheck checked={state.checked} />
          </span>
        )}
      />
    </MenuPrimitive.CheckboxItem>
  )
}

function MenuRadioRow({
  slot,
  className,
  children,
  inset,
  ...props
}: MenuPrimitive.RadioItem.Props & { slot: string; inset?: boolean }) {
  const rowClass = useRowClass()
  return (
    <MenuPrimitive.RadioItem
      data-slot={slot}
      data-pxi
      data-inset={inset}
      className={mergeClass(rowClass, className)}
      {...props}
    >
      {children}
      <MenuPrimitive.RadioItemIndicator
        keepMounted
        render={(indicatorProps, state) => (
          <span
            {...indicatorProps}
            data-slot={`${slot}-indicator`}
            className="pointer-events-none ml-auto flex shrink-0 items-center justify-center"
          >
            <MenuCheck checked={state.checked} />
          </span>
        )}
      />
    </MenuPrimitive.RadioItem>
  )
}

function MenuSubTriggerRow({
  slot,
  className,
  inset,
  children,
  ...props
}: MenuPrimitive.SubmenuTrigger.Props & { slot: string; inset?: boolean }) {
  const rowClass = useRowClass()
  const icons = useIcons()
  const size = useSize()
  const ChevronRight = icons["chevron-right"]
  return (
    <MenuPrimitive.SubmenuTrigger
      data-slot={slot}
      data-pxi
      data-inset={inset}
      className={mergeClass(rowClass, className)}
      {...props}
    >
      {children}
      <span aria-hidden="true" className="ml-auto inline-grid shrink-0 rtl:-scale-x-100">
        <ChevronRight size={size.icon} className={size.icon === 16 ? "size-4" : "size-3.5"} />
      </span>
    </MenuPrimitive.SubmenuTrigger>
  )
}

function MenuLabelRow({
  slot,
  className,
  inset,
  ...props
}: MenuPrimitive.GroupLabel.Props & { slot: string; inset?: boolean }) {
  const size = useSize()
  const compact = size.variant === "compact"
  return (
    <MenuPrimitive.GroupLabel
      data-slot={slot}
      data-inset={inset}
      className={mergeClass(
        cn(
          "shrink-0 text-muted-foreground",
          compact ? "px-1.5 py-1 data-inset:pl-6" : "px-2 py-1.5 data-inset:pl-8",
          size.type.caption,
        ),
        className,
      )}
      {...props}
    />
  )
}

function MenuGroupRow({ slot, className, ...props }: MenuPrimitive.Group.Props & { slot: string }) {
  return (
    <MenuPrimitive.Group
      data-slot={slot}
      className={mergeClass("flex flex-col gap-0.5", className)}
      {...props}
    />
  )
}

function MenuRadioGroupRow({
  slot,
  className,
  ...props
}: MenuPrimitive.RadioGroup.Props & { slot: string }) {
  return (
    <MenuPrimitive.RadioGroup
      data-slot={slot}
      className={mergeClass("flex flex-col gap-0.5", className)}
      {...props}
    />
  )
}

function MenuSeparatorRow({
  slot,
  className,
  ...props
}: MenuPrimitive.Separator.Props & { slot: string }) {
  return (
    <MenuPrimitive.Separator
      data-slot={slot}
      className={mergeClass("-mx-1 my-1 h-px shrink-0 bg-border/60", className)}
      {...props}
    />
  )
}

function MenuShortcutRow({
  slot,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { slot: string }) {
  const size = useSize()
  return (
    <span
      data-slot={slot}
      className={cn(
        "ml-auto inline-flex shrink-0 items-center text-muted-foreground",
        size.type.caption,
        className,
      )}
      {...props}
    >
      {typeof children === "string" ? <KeyCaps keys={children} /> : children}
    </span>
  )
}

export {
  MenuContent,
  MenuCheckboxRow,
  MenuExitProvider,
  MenuGroupRow,
  MenuItemRow,
  MenuLabelRow,
  MenuRadioGroupRow,
  MenuRadioRow,
  MenuSeparatorRow,
  MenuShortcutRow,
  MenuSub,
  MenuSubContent,
  MenuSubTriggerRow,
}
export type { MenuContentProps }
