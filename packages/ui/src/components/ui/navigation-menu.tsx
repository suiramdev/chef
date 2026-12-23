"use client"

import * as React from "react"
import { NavigationMenu as NavigationMenuPrimitive } from "@base-ui/react/navigation-menu"
import { motion } from "motion/react"

import { cn } from "../fluid/lib/utils"
import { spring, exitFallbackMs } from "../fluid/lib/springs"
import { usePopupShape, useShape } from "../fluid/lib/shape-context"
import { typeClass } from "../fluid/lib/size-context"
import { useSurface } from "../fluid/lib/surface-context"
import { surfaceClasses } from "../fluid/lib/surface-classes"
import { popupMotionClass } from "../fluid/lib/popup"
import { useIcons } from "../fluid/lib/icon-context"
import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import { HeldBackgrounds, composeHandlers, useFluidStrip } from "./fluid-strip"

type NavigationMenuActions = NavigationMenuPrimitive.Root.Actions

interface NavigationMenuExitValue {
  open: boolean
  actionsRef: React.RefObject<NavigationMenuActions | null>
}

const NavigationMenuExitContext = React.createContext<NavigationMenuExitValue | null>(null)

function assignRef<T>(target: React.Ref<T> | undefined, node: T | null) {
  if (typeof target === "function") target(node)
  else if (target) target.current = node
}

function useMergedRef<T>(
  ref: React.Ref<T> | undefined,
  own: (node: T | null) => void,
): (node: T | null) => void {
  return React.useCallback(
    (node: T | null) => {
      own(node)
      assignRef(ref, node)
    },
    [ref, own],
  )
}

function NavigationMenu({
  align = "start",
  className,
  children,
  value,
  defaultValue,
  onValueChange,
  actionsRef: actionsRefProp,
  ...props
}: NavigationMenuPrimitive.Root.Props & Pick<NavigationMenuPrimitive.Positioner.Props, "align">) {
  const ownActionsRef = React.useRef<NavigationMenuActions | null>(null)
  const actionsRef = actionsRefProp ?? ownActionsRef
  const [internalOpen, setInternalOpen] = React.useState(defaultValue != null)
  const open = value !== undefined ? value != null : internalOpen
  const exit = React.useMemo(() => ({ open, actionsRef }), [open, actionsRef])

  return (
    <NavigationMenuExitContext.Provider value={exit}>
      <NavigationMenuPrimitive.Root
        data-slot="navigation-menu"
        value={value}
        defaultValue={defaultValue}
        actionsRef={actionsRef}
        onValueChange={(next, details) => {
          if (next == null) details.preventUnmountOnClose()
          setInternalOpen(next != null)
          onValueChange?.(next, details)
        }}
        className={(state) =>
          cn(
            "group/navigation-menu relative flex max-w-max flex-1 items-center justify-center",
            typeof className === "function" ? className(state) : className,
          )
        }
        {...props}
      >
        {children}
        <NavigationMenuPositioner align={align} />
      </NavigationMenuPrimitive.Root>
    </NavigationMenuExitContext.Provider>
  )
}

const LIST_ITEM_SELECTOR = "[data-slot=navigation-menu-trigger], [data-slot=navigation-menu-link]"
const LIST_SELECTOR = "[data-slot=navigation-menu-list]"
const LIST_HELD_ATTRIBUTES = ["data-popup-open"] as const
const isTriggerOpen = (element: HTMLElement) => element.hasAttribute("data-popup-open")

function NavigationMenuList({
  className,
  ref,
  children,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  onClick,
  ...props
}: NavigationMenuPrimitive.List.Props) {
  const shape = useShape()
  const strip = useFluidStrip<HTMLUListElement>({
    itemSelector: LIST_ITEM_SELECTOR,
    containerSelector: LIST_SELECTOR,
    heldAttributes: LIST_HELD_ATTRIBUTES,
    isHeld: isTriggerOpen,
    axis: "x",
  })
  const setRef = useMergedRef(ref, strip.setRef)

  return (
    <NavigationMenuPrimitive.List
      ref={setRef}
      data-slot="navigation-menu-list"
      className={(state) =>
        cn(
          "group relative flex flex-1 list-none items-center justify-center gap-0.5",
          typeof className === "function" ? className(state) : className,
        )
      }
      onMouseEnter={composeHandlers(onMouseEnter, strip.handlers.onMouseEnter)}
      onMouseMove={composeHandlers(onMouseMove, strip.handlers.onMouseMove)}
      onMouseLeave={composeHandlers(onMouseLeave, strip.handlers.onMouseLeave)}
      onClick={composeHandlers(onClick, strip.handlers.onClick)}
      {...props}
    >
      <HeldBackgrounds
        items={strip.heldItems}
        glide
        slot="navigation-menu-open-background"
        className={shape.bg}
      />
      <FluidHoverHighlight
        rect={strip.highlightRect}
        session={strip.session}
        className={shape.bg}
      />
      {children}
    </NavigationMenuPrimitive.List>
  )
}

function NavigationMenuItem({ className, ...props }: NavigationMenuPrimitive.Item.Props) {
  return (
    <NavigationMenuPrimitive.Item
      data-slot="navigation-menu-item"
      className={(state) =>
        cn("relative", typeof className === "function" ? className(state) : className)
      }
      {...props}
    />
  )
}

const triggerClasses = cn(
  "group/navigation-menu-trigger relative z-10 inline-flex h-9 w-max shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-3 whitespace-nowrap text-muted-foreground outline-none select-none transition-colors duration-80",
  "hover:text-foreground data-fluid-hover-active:text-foreground data-popup-open:text-foreground data-active:text-foreground",
  "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
  "disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50",
  "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  typeClass("body", "default"),
)

function navigationMenuTriggerStyle({ className }: { className?: string } = {}) {
  return cn(triggerClasses, className)
}

function TriggerChevron() {
  const icons = useIcons()
  const Chevron = icons["chevron-down"]
  return (
    <span aria-hidden="true" className="relative top-px inline-grid">
      <Chevron size={12} className="size-3" />
    </span>
  )
}

function NavigationMenuTrigger({
  className,
  children,
  render,
  ...props
}: NavigationMenuPrimitive.Trigger.Props) {
  const shape = useShape()
  const rootClasses = cn(triggerClasses, shape.item)
  return (
    <NavigationMenuPrimitive.Trigger
      data-slot="navigation-menu-trigger"
      className={
        typeof className === "function"
          ? (state) => cn(rootClasses, className(state))
          : cn(rootClasses, className)
      }
      render={
        render ??
        ((triggerProps, state) => (
          <button {...triggerProps}>
            {triggerProps.children}
            <TriggerChevron />
          </button>
        ))
      }
      {...props}
    >
      {children}
    </NavigationMenuPrimitive.Trigger>
  )
}

const CONTENT_ITEM_SELECTOR = "[data-slot=navigation-menu-link]"
const CONTENT_SELECTOR = "[data-slot=navigation-menu-content]"
const CONTENT_HELD_ATTRIBUTES = ["data-active"] as const
const isLinkActive = (element: HTMLElement) => element.hasAttribute("data-active")

function NavigationMenuContent({
  className,
  ref,
  children,
  onMouseEnter,
  onMouseMove,
  onMouseLeave,
  onClick,
  ...props
}: NavigationMenuPrimitive.Content.Props) {
  const shape = usePopupShape()
  const strip = useFluidStrip<HTMLDivElement>({
    itemSelector: CONTENT_ITEM_SELECTOR,
    containerSelector: CONTENT_SELECTOR,
    heldAttributes: CONTENT_HELD_ATTRIBUTES,
    isHeld: isLinkActive,
    axis: "xy",
  })
  const setRef = useMergedRef(ref, strip.setRef)

  return (
    <NavigationMenuPrimitive.Content
      ref={setRef}
      data-slot="navigation-menu-content"
      className={(state) =>
        cn(
          "relative h-full w-auto p-1 transition-[opacity,translate] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)]",
          "data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-120",
          "data-starting-style:data-[activation-direction=left]:-translate-x-2 data-starting-style:data-[activation-direction=right]:translate-x-2",
          "data-ending-style:data-[activation-direction=left]:translate-x-2 data-ending-style:data-[activation-direction=right]:-translate-x-2",
          typeof className === "function" ? className(state) : className,
        )
      }
      onMouseEnter={composeHandlers(onMouseEnter, strip.handlers.onMouseEnter)}
      onMouseMove={composeHandlers(onMouseMove, strip.handlers.onMouseMove)}
      onMouseLeave={composeHandlers(onMouseLeave, strip.handlers.onMouseLeave)}
      onClick={composeHandlers(onClick, strip.handlers.onClick)}
      {...props}
    >
      <HeldBackgrounds
        items={strip.heldItems}
        glide={false}
        slot="navigation-menu-active-background"
        className={shape.bg}
      />
      <FluidHoverHighlight
        rect={strip.highlightRect}
        session={strip.session}
        className={shape.bg}
      />
      {children}
    </NavigationMenuPrimitive.Content>
  )
}

function NavigationMenuPositioner({
  className,
  side = "bottom",
  sideOffset = 8,
  align = "start",
  alignOffset = 0,
  ...props
}: NavigationMenuPrimitive.Positioner.Props) {
  const shape = usePopupShape()
  const substrate = useSurface()
  const exit = React.useContext(NavigationMenuExitContext)
  const open = exit?.open ?? true
  const actionsRef = exit?.actionsRef

  const openedRef = React.useRef(open)
  React.useEffect(() => {
    if (open) {
      openedRef.current = true
      return
    }
    if (!openedRef.current || !actionsRef) return
    const id = setTimeout(() => actionsRef.current?.unmount(), exitFallbackMs(spring.moderate))
    return () => clearTimeout(id)
  }, [open, actionsRef])

  return (
    <NavigationMenuPrimitive.Portal>
      <NavigationMenuPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        className={(state) =>
          cn(
            "isolate z-[var(--z-popover,60)] h-(--positioner-height) w-(--positioner-width) max-w-(--available-width) outline-none",
            "transition-[top,left,right,bottom] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)] data-instant:transition-none",
            "before:absolute before:content-[''] data-[side=bottom]:before:inset-x-0 data-[side=bottom]:before:top-[-10px] data-[side=bottom]:before:h-2.5",
            typeof className === "function" ? className(state) : className,
          )
        }
        {...props}
      >
        <motion.div
          className={cn("size-full", popupMotionClass)}
          initial={{ opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }}
          animate={
            open
              ? { opacity: 1, y: 0, scaleY: 1 }
              : { opacity: 0, y: "var(--popup-enter-y)", scaleY: 0.96 }
          }
          transition={open ? spring.moderate : spring.moderate.exit}
          onAnimationComplete={() => {
            if (!open) actionsRef?.current?.unmount()
          }}
        >
          <NavigationMenuPrimitive.Popup
            data-slot="navigation-menu-popup"
            className={cn(
              "relative h-(--popup-height) w-(--popup-width) origin-(--transform-origin) overflow-hidden text-foreground outline-none",
              "transition-[width,height] duration-160 ease-[cubic-bezier(0.23,1,0.32,1)]",
              surfaceClasses(Math.min(substrate + 2, 8), 3),
              shape.container,
            )}
          >
            <NavigationMenuPrimitive.Viewport
              data-slot="navigation-menu-viewport"
              className="relative size-full overflow-hidden"
            />
          </NavigationMenuPrimitive.Popup>
        </motion.div>
      </NavigationMenuPrimitive.Positioner>
    </NavigationMenuPrimitive.Portal>
  )
}

function NavigationMenuLink({ className, ...props }: NavigationMenuPrimitive.Link.Props) {
  const shape = usePopupShape()
  return (
    <NavigationMenuPrimitive.Link
      data-slot="navigation-menu-link"
      className={(state) =>
        cn(
          "relative z-10 flex cursor-pointer items-center gap-2 p-2 text-muted-foreground outline-none transition-colors duration-80",
          "hover:text-foreground data-fluid-hover-active:text-foreground data-active:text-foreground",
          "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)]",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
          typeClass("body", "default"),
          shape.item,
          typeof className === "function" ? className(state) : className,
        )
      }
      {...props}
    />
  )
}

function NavigationMenuIndicator({ className, ...props }: NavigationMenuPrimitive.Icon.Props) {
  return (
    <NavigationMenuPrimitive.Icon
      data-slot="navigation-menu-indicator"
      className={(state) =>
        cn(
          "top-full z-1 flex h-1.5 items-end justify-center overflow-hidden",
          typeof className === "function" ? className(state) : className,
        )
      }
      {...props}
    >
      <div className="relative top-[60%] size-2 rotate-45 rounded-tl-sm bg-border shadow-surface-3" />
    </NavigationMenuPrimitive.Icon>
  )
}

export {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
  NavigationMenuPositioner,
}
