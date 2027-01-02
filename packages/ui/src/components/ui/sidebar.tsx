"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { IconSidebar } from "@pixilui/icons/react/sidebar"
import { cva, type VariantProps } from "class-variance-authority"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { useIsMobile } from "../../hooks/use-mobile"
import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import { useFluidHover, type ItemRect } from "../fluid/hooks/use-fluid-hover"
import { fontWeights } from "../fluid/lib/font-weight"
import { omit } from "../fluid/lib/omit"
import { useShape } from "../fluid/lib/shape-context"
import { formatShortcut, useIsMac } from "../fluid/lib/shortcut"
import { typeClass, useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { surfaceClasses } from "../fluid/lib/surface-classes"
import { SurfaceProvider, useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"
import { Button } from "./button"
import { Input } from "./input"
import { ScrollArea } from "./scroll-area"
import { Separator } from "./separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./sheet"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

const SIDEBAR_COOKIE_NAME = "sidebar_state"
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = "16rem"
const SIDEBAR_WIDTH_MOBILE = "18rem"
const SIDEBAR_WIDTH_ICON = "3rem"
const SIDEBAR_WIDTH_ICON_PADDED = "4rem"
const SIDEBAR_WIDTH_ICON_PADDED_FRAME = "4.125rem"
const SIDEBAR_KEYBOARD_SHORTCUT = "b"
const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
])

type CssVariables = React.CSSProperties & { [key: `--${string}`]: string }

const motionConflicts = [
  "onDrag",
  "onDragStart",
  "onDragEnd",
  "onAnimationStart",
  "onAnimationEnd",
  "onAnimationIteration",
] as const

function isEditableTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable || target instanceof HTMLTextAreaElement) return true
  return target instanceof HTMLInputElement && !NON_TEXT_INPUT_TYPES.has(target.type)
}

function assignRef<T>(ref: React.Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node)
  else if (ref) ref.current = node
}

type SidebarContextProps = {
  state: "expanded" | "collapsed"
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  isMobile: boolean
  toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

function useSidebar() {
  const context = React.useContext(SidebarContext)
  if (!context) {
    throw new Error("useSidebar must be used within a SidebarProvider.")
  }

  return context
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  className,
  style,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const isMobile = useIsMobile()
  const [openMobile, setOpenMobile] = React.useState(false)
  const [_open, _setOpen] = React.useState(defaultOpen)
  const open = openProp ?? _open
  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const openState = typeof value === "function" ? value(open) : value
      if (setOpenProp) {
        setOpenProp(openState)
      } else {
        _setOpen(openState)
      }

      document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
    },
    [setOpenProp, open],
  )

  const toggleSidebar = React.useCallback(() => {
    return isMobile ? setOpenMobile((open) => !open) : setOpen((open) => !open)
  }, [isMobile, setOpen, setOpenMobile])

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === SIDEBAR_KEYBOARD_SHORTCUT &&
        (event.metaKey || event.ctrlKey) &&
        !isEditableTarget(event.target)
      ) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [toggleSidebar])

  const state = open ? "expanded" : "collapsed"

  const contextValue = React.useMemo<SidebarContextProps>(
    () => ({
      state,
      open,
      setOpen,
      isMobile,
      openMobile,
      setOpenMobile,
      toggleSidebar,
    }),
    [state, open, setOpen, isMobile, openMobile, setOpenMobile, toggleSidebar],
  )

  const variables: CssVariables = {
    "--sidebar-width": SIDEBAR_WIDTH,
    "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
    ...style,
  }

  return (
    <SidebarContext.Provider value={contextValue}>
      <div
        data-slot="sidebar-wrapper"
        style={variables}
        className={cn(
          "group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  )
}

function Sidebar({
  side = "left",
  variant = "sidebar",
  collapsible = "offcanvas",
  className,
  children,
  dir,
  ...props
}: React.ComponentProps<"div"> & {
  side?: "left" | "right"
  variant?: "sidebar" | "floating" | "inset"
  collapsible?: "offcanvas" | "icon" | "none"
}) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar()
  const reduceMotion = useReducedMotion() ?? false
  const shape = useShape()
  const level = Math.min(useSurface() + 1, 8)

  if (collapsible === "none") {
    return (
      <div
        data-slot="sidebar"
        className={cn(
          "flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
          className,
        )}
        {...props}
      >
        {children}
      </div>
    )
  }

  if (isMobile) {
    const mobileVariables: CssVariables = { "--sidebar-width": SIDEBAR_WIDTH_MOBILE }

    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          dir={dir}
          data-sidebar="sidebar"
          data-slot="sidebar"
          data-mobile="true"
          showCloseButton={false}
          className="w-(--sidebar-width) gap-0 p-0 text-sidebar-foreground"
          style={mobileVariables}
          side={side}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription>Sidebar navigation.</SheetDescription>
          </SheetHeader>
          <div className="flex h-full w-full flex-col">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  const collapsed = state === "collapsed"
  const padded = variant === "floating" || variant === "inset"
  const iconRail = collapsed && collapsible === "icon"
  const gapWidth = !collapsed
    ? SIDEBAR_WIDTH
    : collapsible === "icon"
      ? padded
        ? SIDEBAR_WIDTH_ICON_PADDED
        : SIDEBAR_WIDTH_ICON
      : "0rem"
  const containerWidth = iconRail
    ? padded
      ? SIDEBAR_WIDTH_ICON_PADDED_FRAME
      : SIDEBAR_WIDTH_ICON
    : SIDEBAR_WIDTH
  const offset =
    collapsed && collapsible === "offcanvas" ? (side === "left" ? "-100%" : "100%") : "0%"
  const transition = reduceMotion ? { duration: 0 } : collapsed ? spring.slow.exit : spring.slow

  return (
    <div
      className="group peer hidden text-sidebar-foreground md:block"
      data-state={state}
      data-collapsible={collapsed ? collapsible : ""}
      data-variant={variant}
      data-side={side}
      data-slot="sidebar"
    >
      <motion.div
        data-slot="sidebar-gap"
        className="relative bg-transparent group-data-[side=right]:rotate-180"
        initial={false}
        animate={{ width: gapWidth }}
        transition={transition}
      />
      <motion.div
        data-slot="sidebar-container"
        data-side={side}
        className={cn(
          "fixed inset-y-0 z-10 hidden h-svh md:flex",
          side === "left" ? "left-0" : "right-0",
          padded && "p-2",
          className,
        )}
        initial={false}
        animate={{ width: containerWidth, x: offset }}
        transition={transition}
        {...omit(props, motionConflicts)}
      >
        <div
          data-sidebar="sidebar"
          data-slot="sidebar-inner"
          className={cn(
            "flex size-full min-h-0 flex-col",
            variant === "floating" ? [shape.container, surfaceClasses(level, 3)] : "bg-sidebar",
          )}
        >
          {variant === "floating" ? (
            <SurfaceProvider value={level}>{children}</SurfaceProvider>
          ) : (
            children
          )}
        </div>
      </motion.div>
    </div>
  )
}

function SidebarTrigger({
  className,
  onClick,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { toggleSidebar, open, openMobile, isMobile } = useSidebar()
  const mac = useIsMac()
  const collapsed = isMobile ? !openMobile : !open

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            data-sidebar="trigger"
            data-slot="sidebar-trigger"
            variant="ghost"
            size="icon-sm"
            className={cn(className)}
            onClick={(event) => {
              onClick?.(event)
              toggleSidebar()
            }}
            {...props}
          />
        }
      >
        {children ?? (
          <>
            <IconSidebar />
            <span className="sr-only">Toggle sidebar</span>
          </>
        )}
      </TooltipTrigger>
      <TooltipContent side="bottom" shortcut={formatShortcut("mod+b", mac)}>
        {collapsed ? "Expand sidebar" : "Collapse sidebar"}
      </TooltipContent>
    </Tooltip>
  )
}

function SidebarRail({ className, ...props }: React.ComponentProps<"button">) {
  const { toggleSidebar } = useSidebar()

  return (
    <button
      data-sidebar="rail"
      data-slot="sidebar-rail"
      aria-label="Toggle sidebar"
      tabIndex={-1}
      onClick={toggleSidebar}
      title="Toggle sidebar"
      className={cn(
        "absolute inset-y-0 z-20 hidden w-4 outline-none group-data-[side=left]:-right-4 group-data-[side=right]:left-0 sm:flex ltr:-translate-x-1/2 rtl:-translate-x-1/2",
        "after:absolute after:inset-y-0 after:start-1/2 after:w-px after:bg-transparent after:transition-colors after:duration-80 hover:after:bg-foreground/25",
        "in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize",
        "[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
        "group-data-[collapsible=offcanvas]:translate-x-0 group-data-[collapsible=offcanvas]:after:left-full hover:group-data-[collapsible=offcanvas]:bg-sidebar",
        "[[data-side=left][data-collapsible=offcanvas]_&]:-right-2",
        "[[data-side=right][data-collapsible=offcanvas]_&]:-left-2",
        className,
      )}
      {...props}
    />
  )
}

const insetRadius = {
  pill: "md:peer-data-[variant=inset]:rounded-3xl",
  rounded: "md:peer-data-[variant=inset]:rounded-xl",
  sharp: "md:peer-data-[variant=inset]:rounded-[1px]",
}

function SidebarInset({ className, ...props }: React.ComponentProps<"main">) {
  const shape = useShape()

  return (
    <main
      data-slot="sidebar-inset"
      className={cn(
        "relative flex w-full flex-1 flex-col bg-background transition-[margin] duration-80",
        "md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:bg-surface-2 md:peer-data-[variant=inset]:shadow-surface-2 md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2",
        insetRadius[shape.variant],
        className,
      )}
      {...props}
    />
  )
}

function SidebarInput({ className, ...props }: React.ComponentProps<typeof Input>) {
  return (
    <Input
      data-slot="sidebar-input"
      data-sidebar="input"
      size="compact"
      className={cn("w-full", className)}
      {...props}
    />
  )
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-header"
      data-sidebar="header"
      className={cn("flex shrink-0 flex-col gap-2 p-2", className)}
      {...props}
    />
  )
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-footer"
      data-sidebar="footer"
      className={cn("flex shrink-0 flex-col gap-2 p-2", className)}
      {...props}
    />
  )
}

function SidebarSeparator({ className, ...props }: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="sidebar-separator"
      data-sidebar="separator"
      className={cn("mx-2 w-auto bg-border", className)}
      {...props}
    />
  )
}

function SidebarContent({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <ScrollArea
      fade
      focusRing="inset"
      data-slot="sidebar-content"
      data-sidebar="content"
      className={cn(
        "min-h-0 w-full flex-1 group-data-[collapsible=icon]:*:data-[slot=scroll-area-viewport]:overflow-hidden!",
        className,
      )}
      {...props}
    >
      <div className="flex w-full min-w-0 flex-col">{children}</div>
    </ScrollArea>
  )
}

function SidebarGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-group"
      data-sidebar="group"
      className={cn("relative flex w-full min-w-0 flex-col p-2", className)}
      {...props}
    />
  )
}

function SidebarGroupLabel({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div"> & React.ComponentProps<"div">) {
  const { variant } = useSize()
  const shape = useShape()

  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          "flex h-8 shrink-0 items-center gap-2 px-2 text-muted-foreground outline-none select-none",
          "transition-[margin,opacity,color] duration-160 ease-out motion-reduce:transition-none",
          "group-data-[collapsible=icon]:-mt-8 group-data-[collapsible=icon]:opacity-0",
          "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)] [&>svg]:size-4 [&>svg]:shrink-0",
          typeClass("caption", variant),
          shape.item,
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "sidebar-group-label",
      sidebar: "group-label",
    },
  })
}

function SidebarGroupAction({
  className,
  render,
  ...props
}: useRender.ComponentProps<"button"> & React.ComponentProps<"button">) {
  const shape = useShape()

  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        className: cn(
          "absolute top-3 right-3.5 flex size-6 items-center justify-center p-0 text-muted-foreground outline-none",
          "transition-colors duration-80 hover:bg-hover hover:text-foreground",
          "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
          "group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0",
          shape.item,
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "sidebar-group-action",
      sidebar: "group-action",
    },
  })
}

function SidebarGroupContent({ className, ...props }: React.ComponentProps<"div">) {
  const { text } = useSize()

  return (
    <div
      data-slot="sidebar-group-content"
      data-sidebar="group-content"
      className={cn("w-full", text, className)}
      {...props}
    />
  )
}

type RowEntry = { button: HTMLElement | null; active: boolean }

type MenuScopeValue = {
  setRow: (row: HTMLElement, entry: RowEntry) => void
  removeRow: (row: HTMLElement) => void
  refresh: () => void
}

const MenuScopeContext = React.createContext<MenuScopeValue | null>(null)

type MenuItemContextValue = {
  isSubRow: boolean
  setButton: (button: HTMLElement | null) => void
  setActive: (active: boolean) => void
  action: "none" | "always" | "hover"
  hasBadge: boolean
  setAction: (action: "none" | "always" | "hover") => void
  setHasBadge: (hasBadge: boolean) => void
}

const MenuItemContext = React.createContext<MenuItemContextValue | null>(null)

const SKIPPED_CONTROL = ':disabled, [disabled], [aria-disabled="true"], [data-disabled]'

function hasLayout(element: HTMLElement) {
  return element.isConnected && element.getClientRects().length > 0
}

function rowSkipped(element: HTMLElement) {
  return (
    element.closest('[data-sidebar="menu-sub"][data-state="closed"]') !== null ||
    element.matches(SKIPPED_CONTROL)
  )
}

function byDomOrder(a: HTMLElement, b: HTMLElement) {
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

function sameElements(a: readonly HTMLElement[], b: readonly HTMLElement[]) {
  return a.length === b.length && a.every((element, index) => element === b[index])
}

function sameRect(a: ItemRect | null, b: ItemRect | null) {
  if (a === b) return true
  if (!a || !b) return false
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
}

type OverlayTarget = { row: HTMLElement | null; rect: ItemRect | null; rowChanged: boolean }

const NO_TARGET: OverlayTarget = { row: null, rect: null, rowChanged: false }

function retarget(previous: OverlayTarget, row: HTMLElement | null, rect: ItemRect | null) {
  if (previous.row === row && sameRect(previous.rect, rect)) return previous
  return { row, rect, rowChanged: previous.row !== row }
}

function retargetAll(
  previous: Map<string, OverlayTarget>,
  next: { key: string; row: HTMLElement; rect: ItemRect }[],
) {
  let changed = previous.size !== next.length
  const targets = new Map<string, OverlayTarget>()
  for (const { key, row, rect } of next) {
    const before = previous.get(key)
    const after = retarget(before ?? NO_TARGET, row, rect)
    if (after !== before) changed = true
    targets.set(key, after)
  }
  return changed ? targets : previous
}

const menuOpen = () => document.querySelector('[role="menu"]') !== null

const ROW_NAVIGATION_KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"])

function useMenuScope(containerRef: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  const { activeIndex, setActiveIndex, itemRects, isMeasured, session, handlers, registerItem } =
    useFluidHover(containerRef, { isItemDisabled: rowSkipped })
  const shape = useShape()
  const reduceMotion = useReducedMotion() ?? false
  const entriesRef = React.useRef(new Map<HTMLElement, RowEntry>())
  const registeredRef = React.useRef<HTMLElement[]>([])
  const rowsRef = React.useRef<HTMLElement[]>([])
  const queuedRef = React.useRef(false)
  const pointerRef = React.useRef<{ x: number; y: number } | null>(null)
  const [rows, setRows] = React.useState<HTMLElement[]>([])
  const [activeRows, setActiveRows] = React.useState<HTMLElement[]>([])
  const [focusedRow, setFocusedRow] = React.useState<HTMLElement | null>(null)

  const sync = React.useCallback(() => {
    queuedRef.current = false
    const visible = [...entriesRef.current].flatMap(([row, { button }]) =>
      button && row.isConnected && hasLayout(button) ? [{ row, button }] : [],
    )
    visible.sort((a, b) => byDomOrder(a.button, b.button))
    const previous = registeredRef.current
    const buttons = visible.map(({ button }) => button)
    const moved = !sameElements(previous, buttons)
    previous.forEach((button, index) => {
      if (buttons[index] !== button) registerItem(index, null)
    })
    buttons.forEach((button, index) => {
      if (previous[index] !== button) registerItem(index, button)
    })
    registeredRef.current = buttons
    const ordered = visible.map(({ row }) => row)
    rowsRef.current = ordered
    setRows((current) => (sameElements(current, ordered) ? current : ordered))
    const active = visible
      .filter(({ row, button }) => entriesRef.current.get(row)?.active && !rowSkipped(button))
      .map(({ row }) => row)
    setActiveRows((current) => (sameElements(current, active) ? current : active))
    const pointer = pointerRef.current
    if (moved && pointer && !menuOpen()) {
      const target = document.elementFromPoint(pointer.x, pointer.y)
      const index = buttons.findIndex((button) => button.contains(target) && !rowSkipped(button))
      setActiveIndex(index === -1 ? null : index)
      return
    }
    setActiveIndex((current) => {
      if (current === null) return current
      const button = buttons[current]
      return button && button === previous[current] && !rowSkipped(button) ? current : null
    })
  }, [registerItem, setActiveIndex])

  const schedule = React.useCallback(() => {
    if (queuedRef.current) return
    queuedRef.current = true
    queueMicrotask(sync)
  }, [sync])

  React.useEffect(() => {
    const container = containerRef.current
    if (!enabled || !container || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    const reorders = new MutationObserver(schedule)
    reorders.observe(container, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      reorders.disconnect()
    }
  }, [enabled, containerRef, schedule])

  const value = React.useMemo<MenuScopeValue>(
    () => ({
      setRow: (row, entry) => {
        entriesRef.current.set(row, entry)
        schedule()
      },
      removeRow: (row) => {
        entriesRef.current.delete(row)
        schedule()
      },
      refresh: schedule,
    }),
    [schedule],
  )

  const containerProps = {
    onMouseEnter: handlers.onMouseEnter,
    onMouseLeave: () => {
      pointerRef.current = null
      handlers.onMouseLeave()
    },
    onClick: handlers.onClick,
    onMouseMove: (event: React.MouseEvent) => {
      pointerRef.current = { x: event.clientX, y: event.clientY }
      if (menuOpen()) return
      handlers.onMouseMove(event)
    },
    onFocus: (event: React.FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return
      const index = registeredRef.current.indexOf(event.target)
      if (index === -1) return
      const focusVisible = event.target.matches(":focus-visible")
      if (focusVisible) pointerRef.current = null
      setActiveIndex(index)
      setFocusedRow(focusVisible ? (rowsRef.current[index] ?? null) : null)
    },
    onBlur: (event: React.FocusEvent) => {
      const next = event.relatedTarget
      if (next instanceof Node && containerRef.current?.contains(next)) return
      setFocusedRow(null)
      setActiveIndex(null)
    },
    onPointerDown: () => setFocusedRow(null),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (!ROW_NAVIGATION_KEYS.has(event.key) || !(event.target instanceof HTMLElement)) return
      const items = registeredRef.current.filter((button) => !rowSkipped(button))
      const current = items.indexOf(event.target)
      if (current === -1) return
      event.preventDefault()
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : event.key === "ArrowDown"
              ? (current + 1) % items.length
              : (current - 1 + items.length) % items.length
      items[next]?.focus()
    },
  }

  const rectOf = (row: HTMLElement | null) => {
    if (!row) return null
    const index = rows.indexOf(row)
    return index === -1 ? null : (itemRects[index] ?? null)
  }

  const activeRects = activeRows.flatMap((row, index) => {
    const rect = rectOf(row)
    return rect ? [{ key: String(index), row, rect }] : []
  })
  const hoveredRow = activeIndex === null ? null : (rows[activeIndex] ?? null)
  const hoverRect = rectOf(hoveredRow)
  const focusRect = rectOf(focusedRow)

  const [targets, setTargets] = React.useState(() => ({
    hover: NO_TARGET,
    focus: NO_TARGET,
    actives: new Map<string, OverlayTarget>(),
  }))
  const hoverTarget = retarget(targets.hover, hoveredRow, hoverRect)
  const focusTarget = retarget(targets.focus, focusedRow, focusRect)
  const activeTargets = retargetAll(targets.actives, activeRects)
  if (
    hoverTarget !== targets.hover ||
    focusTarget !== targets.focus ||
    activeTargets !== targets.actives
  ) {
    setTargets({ hover: hoverTarget, focus: focusTarget, actives: activeTargets })
  }

  const glide = (
    changed: boolean | undefined,
    tier: typeof spring.moderate | typeof spring.fast,
  ) => (changed && !reduceMotion ? { ...tier, opacity: { duration: 0.08 } } : { duration: 0 })

  const overlays =
    enabled && isMeasured ? (
      <>
        <AnimatePresence>
          {activeRects.map(({ key, rect }) => (
            <motion.div
              key={key}
              aria-hidden
              data-slot="sidebar-menu-active"
              className={cn("pointer-events-none absolute bg-active", shape.bg)}
              initial={false}
              animate={{
                top: rect.top,
                left: rect.left,
                width: rect.width,
                height: rect.height,
                opacity: 1,
              }}
              exit={{ opacity: 0, transition: spring.moderate.exit }}
              transition={glide(activeTargets.get(key)?.rowChanged, spring.moderate)}
            />
          ))}
        </AnimatePresence>
        <FluidHoverHighlight
          rect={hoverRect}
          session={session}
          className={shape.bg}
          transition={hoverTarget.rowChanged ? undefined : false}
        />
        <AnimatePresence>
          {focusRect && (
            <motion.div
              aria-hidden
              data-slot="sidebar-menu-focus"
              className={cn(
                "pointer-events-none absolute z-20 border border-[color:var(--focus-ring)]",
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
              transition={glide(focusTarget.rowChanged, spring.fast)}
            />
          )}
        </AnimatePresence>
      </>
    ) : null

  return { value, containerProps, overlays }
}

function SidebarMenu({ className, children, ...props }: React.ComponentProps<"ul">) {
  const parent = React.useContext(MenuScopeContext)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const scope = useMenuScope(containerRef, parent === null)
  const sidebarState = React.useContext(SidebarContext)?.state
  const refresh = (parent ?? scope.value).refresh

  React.useLayoutEffect(() => {
    refresh()
  }, [sidebarState, refresh])

  const list = (
    <ul
      data-slot="sidebar-menu"
      data-sidebar="menu"
      className={cn("relative flex w-full min-w-0 flex-col gap-0.5", className)}
      {...props}
    >
      {children}
    </ul>
  )

  if (parent) return list

  return (
    <MenuScopeContext.Provider value={scope.value}>
      <div
        ref={containerRef}
        data-slot="sidebar-menu-scope"
        className="relative w-full min-w-0"
        {...scope.containerProps}
      >
        {scope.overlays}
        {list}
      </div>
    </MenuScopeContext.Provider>
  )
}

function useMenuRow(ref: React.Ref<HTMLLIElement> | undefined, isSubRow: boolean) {
  const scope = React.useContext(MenuScopeContext)
  const handle = React.useRef<{ row: HTMLLIElement | null } & RowEntry>({
    row: null,
    button: null,
    active: false,
  })
  const [action, setAction] = React.useState<"none" | "always" | "hover">("none")
  const [hasBadge, setHasBadge] = React.useState(false)

  const publish = React.useCallback(() => {
    const { row, button, active } = handle.current
    if (row && scope) scope.setRow(row, { button, active })
  }, [scope])

  const attach = React.useCallback(
    (node: HTMLLIElement | null) => {
      const previous = handle.current.row
      if (previous && previous !== node) scope?.removeRow(previous)
      handle.current.row = node
      publish()
      assignRef(ref, node)
    },
    [scope, publish, ref],
  )

  const setButton = React.useCallback(
    (button: HTMLElement | null) => {
      if (handle.current.button === button) return
      handle.current.button = button
      publish()
    },
    [publish],
  )

  const setActive = React.useCallback(
    (active: boolean) => {
      if (handle.current.active === active) return
      handle.current.active = active
      publish()
    },
    [publish],
  )

  const item = React.useMemo<MenuItemContextValue>(
    () => ({ isSubRow, setButton, setActive, action, hasBadge, setAction, setHasBadge }),
    [isSubRow, setButton, setActive, action, hasBadge],
  )

  return { item, attach }
}

function useRowRegistration(isActive: boolean) {
  const item = React.useContext(MenuItemContext)
  const scope = React.useContext(MenuScopeContext)
  const setButton = item?.setButton
  const setActive = item?.setActive

  React.useLayoutEffect(() => {
    setActive?.(isActive)
  }, [isActive, setActive])

  React.useLayoutEffect(() => () => setActive?.(false), [setActive])

  const ref = React.useCallback((node: HTMLElement | null) => setButton?.(node), [setButton])

  return { ref, scoped: scope !== null && item !== null, item }
}

const rowGutters = {
  none: { rest: "pr-2", hover: "" },
  always: {
    rest: "pr-[34px]",
    hover: "",
  },
  hover: {
    rest: "pr-2",
    hover:
      "group-hover/menu-item:pr-[34px] group-focus-within/menu-item:pr-[34px] group-hover/menu-sub-item:pr-[34px] group-focus-within/menu-sub-item:pr-[34px]",
  },
}

const badgeGutters = {
  none: { rest: "pr-9", hover: "" },
  always: { rest: "pr-16", hover: "" },
  hover: {
    rest: "pr-9",
    hover:
      "group-hover/menu-item:pr-16 group-focus-within/menu-item:pr-16 group-hover/menu-sub-item:pr-16 group-focus-within/menu-sub-item:pr-16",
  },
}

function rowGutter(item: MenuItemContextValue | null) {
  const gutter = (item?.hasBadge ? badgeGutters : rowGutters)[item?.action ?? "none"]
  return cn(gutter.rest, gutter.hover)
}

const scopedRowClasses =
  "text-muted-foreground data-active:text-foreground data-fluid-hover-active:text-foreground data-popup-open:text-foreground"

const standaloneRowClasses =
  "text-muted-foreground hover:bg-hover hover:text-foreground data-active:bg-active data-active:text-foreground focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]"

function SidebarMenuItem({ className, ref, ...props }: React.ComponentProps<"li">) {
  const { item, attach } = useMenuRow(ref, false)
  const { variant } = useSize()

  return (
    <MenuItemContext.Provider value={item}>
      <li
        ref={attach}
        data-slot="sidebar-menu-item"
        data-sidebar="menu-item"
        className={cn(
          "group/menu-item relative",
          variant === "compact" ? "[--row-h:28px]" : "[--row-h:32px]",
          "has-[>[data-size=sm]]:[--row-h:28px] has-[>[data-size=lg]]:[--row-h:48px]",
          className,
        )}
        {...props}
      />
    </MenuItemContext.Provider>
  )
}

const sidebarMenuButtonVariants = cva(
  "peer/menu-button group/menu-button relative flex w-full min-w-0 cursor-pointer items-center gap-2 overflow-hidden pl-2 text-left outline-none select-none transition-[color,padding] duration-80 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 group-data-[collapsible=icon]:size-8! group-data-[collapsible=icon]:p-2! [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
  {
    variants: {
      variant: {
        default: "",
        outline: "bg-background shadow-[0_0_0_1px_var(--border)]",
      },
      size: {
        default: "",
        sm: "",
        lg: "group-data-[collapsible=icon]:p-0!",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)

function SidebarMenuButton({
  render,
  isActive = false,
  isSelected = false,
  variant = "default",
  size = "default",
  tooltip,
  className,
  ...props
}: useRender.ComponentProps<"button"> &
  React.ComponentProps<"button"> & {
    isActive?: boolean
    isSelected?: boolean
    tooltip?: string | React.ComponentProps<typeof TooltipContent>
  } & VariantProps<typeof sidebarMenuButtonVariants>) {
  const { isMobile, state } = useSidebar()
  const { ref, scoped, item } = useRowRegistration(isActive)
  const sizes = useSize()
  const shape = useShape()
  const height =
    size === "sm" ? "h-7" : size === "lg" ? "h-12" : sizes.variant === "compact" ? "h-7" : "h-8"
  const text = size === "sm" ? typeClass("body", "compact") : sizes.text

  const comp = useRender({
    defaultTagName: "button",
    ref,
    props: mergeProps<"button">(
      {
        className: cn(
          sidebarMenuButtonVariants({ variant, size }),
          height,
          text,
          shape.item,
          rowGutter(item),
          scoped ? scopedRowClasses : standaloneRowClasses,
          "data-[selected]:bg-selected data-[selected]:text-foreground",
          className,
        ),
        style: isActive ? { fontVariationSettings: fontWeights.semibold } : undefined,
      },
      props,
    ),
    render: !tooltip ? render : <TooltipTrigger render={render} />,
    state: {
      slot: "sidebar-menu-button",
      sidebar: "menu-button",
      size,
      active: isActive,
      selected: isSelected,
    },
  })

  if (!tooltip) {
    return comp
  }

  if (typeof tooltip === "string") {
    tooltip = {
      children: tooltip,
    }
  }

  return (
    <Tooltip>
      {comp}
      <TooltipContent
        side="right"
        align="center"
        hidden={state !== "collapsed" || isMobile}
        {...tooltip}
      />
    </Tooltip>
  )
}

const ACTION_TOP = "top-[calc((var(--row-h,32px)_-_24px)/2)]"
const BADGE_TOP = "top-[calc((var(--row-h,32px)_-_20px)/2)]"

function SidebarMenuAction({
  className,
  render,
  showOnHover = false,
  ...props
}: useRender.ComponentProps<"button"> &
  React.ComponentProps<"button"> & {
    showOnHover?: boolean
  }) {
  const item = React.useContext(MenuItemContext)
  const shape = useShape()
  const setAction = item?.setAction

  React.useLayoutEffect(() => {
    setAction?.(showOnHover ? "hover" : "always")
    return () => setAction?.("none")
  }, [setAction, showOnHover])

  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        className: cn(
          "absolute right-1.5 z-10 flex size-6 items-center justify-center p-0 text-muted-foreground outline-none",
          ACTION_TOP,
          item?.hasBadge && "right-8.5",
          "transition-[color,background-color,opacity] duration-80 hover:bg-hover hover:text-foreground",
          "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
          "group-data-[collapsible=icon]:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0",
          shape.item,
          showOnHover &&
            (item?.isSubRow
              ? "group-focus-within/menu-sub-item:opacity-100 group-hover/menu-sub-item:opacity-100 aria-expanded:opacity-100 data-popup-open:opacity-100 md:opacity-0"
              : "peer-hover/menu-button:opacity-100 peer-focus-visible/menu-button:opacity-100 peer-data-active/menu-button:text-foreground hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 data-popup-open:opacity-100 md:opacity-0"),
          className,
        ),
      },
      props,
    ),
    render,
    state: {
      slot: "sidebar-menu-action",
      sidebar: "menu-action",
    },
  })
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"div">) {
  const item = React.useContext(MenuItemContext)
  const { variant } = useSize()
  const setHasBadge = item?.setHasBadge

  React.useLayoutEffect(() => {
    setHasBadge?.(true)
    return () => setHasBadge?.(false)
  }, [setHasBadge])

  return (
    <div
      data-slot="sidebar-menu-badge"
      data-sidebar="menu-badge"
      className={cn(
        "pointer-events-none absolute right-2 z-10 flex h-5 min-w-5 items-center justify-center px-1 text-muted-foreground tabular-nums select-none",
        BADGE_TOP,
        typeClass("micro", variant),
        "transition-colors duration-80 group-data-[collapsible=icon]:hidden peer-data-active/menu-button:text-foreground peer-data-fluid-hover-active/menu-button:text-foreground",
        className,
      )}
      {...props}
    />
  )
}

const SKELETON_WIDTHS = ["62%", "74%", "55%", "82%", "68%"]

function SidebarMenuSkeleton({
  className,
  showIcon = false,
  ...props
}: React.ComponentProps<"div"> & {
  showIcon?: boolean
}) {
  const { variant } = useSize()
  const id = React.useId()
  let sum = 0
  for (let index = 0; index < id.length; index++) sum += id.charCodeAt(index)
  const width = SKELETON_WIDTHS[sum % SKELETON_WIDTHS.length]

  return (
    <div
      data-slot="sidebar-menu-skeleton"
      data-sidebar="menu-skeleton"
      className={cn(
        "flex items-center gap-2 px-2",
        variant === "compact" ? "h-7" : "h-8",
        className,
      )}
      {...props}
    >
      {showIcon && (
        <div
          data-sidebar="menu-skeleton-icon"
          className="size-4 shrink-0 animate-pulse rounded-md bg-hover motion-reduce:animate-none"
        />
      )}
      <div
        data-sidebar="menu-skeleton-text"
        className="h-4 flex-1 animate-pulse rounded-md bg-hover motion-reduce:animate-none"
        style={{ maxWidth: width }}
      />
    </div>
  )
}

function SidebarMenuSub({
  className,
  open,
  ref,
  ...props
}: React.ComponentProps<"ul"> & { open?: boolean }) {
  const scope = React.useContext(MenuScopeContext)
  const refresh = scope?.refresh
  const containerRef = React.useRef<HTMLUListElement | null>(null)
  const [contentHeight, setContentHeight] = React.useState<number | null>(null)
  const [previousOpen, setPreviousOpen] = React.useState(open)
  const [toggling, setToggling] = React.useState(false)
  const collapsible = open !== undefined
  const shown = open !== false

  if (previousOpen !== open) {
    setPreviousOpen(open)
    setToggling(true)
  }

  React.useLayoutEffect(() => {
    refresh?.()
  }, [shown, refresh])

  React.useLayoutEffect(() => {
    const element = containerRef.current
    if (!collapsible || !element || typeof ResizeObserver === "undefined") return
    const measure = () => setContentHeight(element.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [collapsible])

  const list = (
    <ul
      ref={(node) => {
        containerRef.current = node
        assignRef(ref, node)
      }}
      data-slot="sidebar-menu-sub"
      data-sidebar="menu-sub"
      data-state={shown ? "open" : "closed"}
      aria-hidden={shown ? undefined : true}
      className={cn(
        "relative ml-[15px] flex min-w-0 flex-col gap-0.5 border-l border-border py-0.5 pl-2 group-data-[collapsible=icon]:hidden",
        className,
      )}
      {...props}
    />
  )

  if (!collapsible) return list

  const measured = contentHeight !== null

  return (
    <motion.div
      data-slot="sidebar-menu-sub-wrapper"
      className={cn("overflow-hidden", !measured && !shown && "h-0")}
      initial={false}
      animate={
        measured
          ? { height: shown ? contentHeight : 0, opacity: shown ? 1 : 0 }
          : { opacity: shown ? 1 : 0 }
      }
      transition={toggling ? (shown ? spring.moderate : spring.moderate.exit) : { duration: 0 }}
      onAnimationComplete={() => setToggling(false)}
    >
      {list}
    </motion.div>
  )
}

function SidebarMenuSubItem({ className, ref, ...props }: React.ComponentProps<"li">) {
  const { item, attach } = useMenuRow(ref, true)
  const { variant } = useSize()

  return (
    <MenuItemContext.Provider value={item}>
      <li
        ref={attach}
        data-slot="sidebar-menu-sub-item"
        data-sidebar="menu-sub-item"
        className={cn(
          "group/menu-sub-item relative",
          variant === "compact" ? "[--row-h:24px]" : "[--row-h:28px]",
          "has-[>[data-size=sm]]:[--row-h:24px]",
          className,
        )}
        {...props}
      />
    </MenuItemContext.Provider>
  )
}

function SidebarMenuSubButton({
  render,
  size = "md",
  isActive = false,
  className,
  ...props
}: useRender.ComponentProps<"a"> &
  React.ComponentProps<"a"> & {
    size?: "sm" | "md"
    isActive?: boolean
  }) {
  const { ref, scoped, item } = useRowRegistration(isActive)
  const sizes = useSize()
  const shape = useShape()
  const height = size === "sm" || sizes.variant === "compact" ? "h-6" : "h-7"
  const text = size === "sm" ? typeClass("body", "compact") : sizes.text

  return useRender({
    defaultTagName: "a",
    ref,
    props: mergeProps<"a">(
      {
        className: cn(
          "relative flex w-full min-w-0 cursor-pointer items-center gap-2 overflow-hidden pl-2 text-left outline-none select-none",
          "transition-[color,padding] duration-80 aria-disabled:pointer-events-none aria-disabled:opacity-50",
          "group-data-[collapsible=icon]:hidden [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0",
          height,
          text,
          shape.item,
          rowGutter(item),
          scoped ? scopedRowClasses : standaloneRowClasses,
          className,
        ),
        style: isActive ? { fontVariationSettings: fontWeights.semibold } : undefined,
      },
      props,
    ),
    render,
    state: {
      slot: "sidebar-menu-sub-button",
      sidebar: "menu-sub-button",
      size,
      active: isActive,
    },
  })
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
}
