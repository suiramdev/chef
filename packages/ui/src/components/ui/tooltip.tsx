"use client"

import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { motion } from "motion/react"
import {
  createContext,
  useContext,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react"
import { fontWeights } from "../fluid/lib/font-weight"
import { KeyCaps } from "../fluid/lib/key-cap"
import { useShape } from "../fluid/lib/shape-context"
import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"
import { motionSafeProps, usePopupExit } from "./popup-exit"

const TooltipDelayContext = createContext<number | undefined>(undefined)

function TooltipProvider({ delay = 0, children }: { delay?: number; children?: ReactNode }) {
  return <TooltipDelayContext.Provider value={delay}>{children}</TooltipDelayContext.Provider>
}

type TooltipActions = RefObject<TooltipPrimitive.Root.Actions | null>

const TooltipExitContext = createContext<TooltipActions | null>(null)

function Tooltip({
  open: openProp,
  defaultOpen = false,
  onOpenChange: onOpenChangeProp,
  actionsRef: actionsRefProp,
  ...props
}: TooltipPrimitive.Root.Props) {
  const exit = usePopupExit({
    open: openProp,
    defaultOpen,
    onOpenChange: onOpenChangeProp,
    actionsRef: actionsRefProp,
    tier: spring.fast,
  })

  return (
    <TooltipExitContext.Provider value={exit.actionsRef}>
      <TooltipPrimitive.Root
        data-slot="tooltip"
        {...props}
        open={exit.rootOpen}
        onOpenChange={exit.onOpenChange}
        actionsRef={exit.actionsRef}
      />
    </TooltipExitContext.Provider>
  )
}

function TooltipTrigger({ delay, ...props }: TooltipPrimitive.Trigger.Props) {
  const providerDelay = useContext(TooltipDelayContext)

  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      delay={delay ?? providerDelay}
      {...props}
    />
  )
}

function slideOffset(side: string) {
  switch (side) {
    case "bottom":
      return { x: 0, y: -4 }
    case "left":
    case "inline-start":
      return { x: 4, y: 0 }
    case "right":
    case "inline-end":
      return { x: -4, y: 0 }
    default:
      return { x: 0, y: 4 }
  }
}

function TooltipShortcut({
  children,
  className,
}: {
  children: string | readonly string[]
  className?: string
}) {
  return <KeyCaps keys={children} tone="inverted" className={cn("-my-1.5", className)} />
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 8,
  align = "center",
  alignOffset = 0,
  shortcut,
  children,
  ...props
}: TooltipPrimitive.Popup.Props &
  Pick<TooltipPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset"> & {
    shortcut?: string | readonly string[]
  }) {
  const shape = useShape()
  const actionsRef = useContext(TooltipExitContext)

  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-[var(--z-tooltip,70)]"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "inline-flex w-fit max-w-xs items-center gap-1.5 bg-foreground px-2 py-1 text-caption text-background outline-none",
            "has-data-[slot=kbd]:pr-1 **:data-[slot=kbd]:-my-1.5 **:data-[slot=kbd]:bg-background/15 **:data-[slot=kbd]:text-background",
            shape.bg,
            className,
          )}
          {...props}
          render={(popupProps, state) => {
            const exiting = state.transitionStatus === "ending"
            const offset = slideOffset(state.side)
            const instant = state.instant === "dismiss"
            const { style, ...rest } = motionSafeProps(popupProps)
            return (
              <motion.div
                {...rest}
                style={{ ...style, fontVariationSettings: fontWeights.normal }}
                initial={{ opacity: 0, ...offset }}
                animate={exiting ? { opacity: 0, ...offset } : { opacity: 1, x: 0, y: 0 }}
                transition={exiting ? (instant ? { duration: 0 } : spring.fast.exit) : spring.fast}
                onAnimationComplete={() => {
                  if (exiting) actionsRef?.current?.unmount()
                }}
              />
            )
          }}
        >
          {children}
          {shortcut != null && shortcut.length > 0 ? (
            <TooltipShortcut>{shortcut}</TooltipShortcut>
          ) : null}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  )
}

function WithTooltip({
  label,
  side,
  align,
  shortcut,
  children,
}: Pick<ComponentProps<typeof TooltipContent>, "side" | "align" | "shortcut"> & {
  label: ReactNode
  children: ReactElement
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side} align={align} shortcut={shortcut}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider, TooltipShortcut, WithTooltip }
