"use client"

import type { ReactNode } from "react"
import { Toast as ToastPrimitive } from "@base-ui/react/toast"

import { fontWeights } from "../fluid/lib/font-weight"
import { useIcons } from "../fluid/lib/icon-context"
import { useShape } from "../fluid/lib/shape-context"
import { useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { surfaceClasses } from "../fluid/lib/surface-classes"
import { SurfaceProvider, useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"
import { Button } from "./button"
import { springTimingVars } from "./css-spring"
import { IconDone } from "@pixilui/icons/react/done"
import { IconFailed } from "@pixilui/icons/react/failed"
import { IconInfo } from "@pixilui/icons/react/info"
import { IconWarning } from "@pixilui/icons/react/warning"
import { Spinner } from "./spinner"

const toast = ToastPrimitive.createToastManager()

function ToastProvider({ ...props }: ToastPrimitive.Provider.Props) {
  return <ToastPrimitive.Provider {...props} />
}

function ToastPortal({ ...props }: ToastPrimitive.Portal.Props) {
  return <ToastPrimitive.Portal data-slot="toast-portal" {...props} />
}

const toastTiming = springTimingVars(spring.moderate)

const TOAST_OFFSET = 3

function ToastViewport({ className, style, ...props }: ToastPrimitive.Viewport.Props) {
  return (
    <ToastPrimitive.Viewport
      data-slot="toast-viewport"
      className={cn(
        "pointer-events-none fixed inset-x-4 bottom-4 z-[var(--z-tooltip,70)] mx-auto w-auto max-w-sm outline-none sm:right-4 sm:left-auto sm:mx-0 sm:w-full",
        className,
      )}
      style={
        typeof style === "function"
          ? (state) => ({ ...toastTiming, ...style(state) })
          : { ...toastTiming, ...style }
      }
      {...props}
    />
  )
}

function Toast({ className, children, ...props }: ToastPrimitive.Root.Props) {
  const shape = useShape()
  const level = Math.min(useSurface() + TOAST_OFFSET, 8)

  return (
    <ToastPrimitive.Root
      data-slot="toast"
      className={cn(
        "group/toast pointer-events-auto absolute right-0 bottom-0 z-[calc(1000-var(--toast-index))] w-full origin-bottom text-foreground will-change-transform outline-none select-none focus-visible:ring-1 focus-visible:ring-ring",
        surfaceClasses(level, level),
        shape.container,
        "[--gap:0.75rem] [--height:var(--toast-frontmost-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset-y)*-1+calc(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-movement-y))] [--peek:0.75rem] [--scale:calc(max(0,1-(var(--toast-index)*0.1)))] [--shrink:calc(1-var(--scale))]",
        "h-(--height) [transform:translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))]",
        "transition-[transform,opacity,height] duration-(--fluid-enter-duration) ease-(--fluid-enter-ease)",
        "after:absolute after:top-full after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
        "data-expanded:h-(--toast-height) data-expanded:[transform:translateX(var(--toast-swipe-movement-x))_translateY(var(--offset-y))]",
        "data-limited:opacity-0 data-starting-style:opacity-0 data-starting-style:[transform:translateY(calc(100%+1rem))_scale(0.96)]",
        "data-ending-style:opacity-0 data-ending-style:duration-(--fluid-exit-duration) data-ending-style:ease-out",
        "[&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:translateY(calc(100%+1rem))_scale(0.96)]",
        "data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+150%))]",
        "data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-movement-x)-150%))_translateY(var(--offset-y))]",
        "data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]",
        "data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-movement-y)-150%))]",
        "data-expanded:data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+150%))]",
        "data-expanded:data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-movement-x)-150%))_translateY(var(--offset-y))]",
        "data-expanded:data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]",
        "data-expanded:data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-movement-y)-150%))]",
        "motion-reduce:data-starting-style:[transform:none] motion-reduce:[&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:none]",
        className,
      )}
      {...props}
    >
      <SurfaceProvider value={level}>{children}</SurfaceProvider>
    </ToastPrimitive.Root>
  )
}

function ToastContent({ className, ...props }: ToastPrimitive.Content.Props) {
  const compact = useSize().variant === "compact"
  return (
    <ToastPrimitive.Content
      data-slot="toast-content"
      className={cn(
        "flex h-full items-center overflow-hidden transition-opacity duration-(--fluid-enter-duration) ease-(--fluid-enter-ease) data-behind:opacity-0 data-expanded:opacity-100",
        compact ? "gap-2.5 p-3" : "gap-3 p-4",
        className,
      )}
      {...props}
    />
  )
}

function ToastTitle({ className, style, ...props }: ToastPrimitive.Title.Props) {
  const sizeClasses = useSize()
  return (
    <ToastPrimitive.Title
      data-slot="toast-title"
      className={cn(sizeClasses.type.subtitle, "text-foreground", className)}
      style={
        typeof style === "function"
          ? (state) => ({ fontVariationSettings: fontWeights.semibold, ...style(state) })
          : { fontVariationSettings: fontWeights.semibold, ...style }
      }
      {...props}
    />
  )
}

function ToastDescription({ className, ...props }: ToastPrimitive.Description.Props) {
  const sizeClasses = useSize()
  return (
    <ToastPrimitive.Description
      data-slot="toast-description"
      className={cn(sizeClasses.type.body, "text-muted-foreground", className)}
      {...props}
    />
  )
}

function ToastAction({
  className,
  render = <Button variant="outline" size="sm" />,
  ...props
}: ToastPrimitive.Action.Props) {
  return (
    <ToastPrimitive.Action
      data-slot="toast-action"
      render={render}
      className={cn("shrink-0", className)}
      {...props}
    />
  )
}

function ToastClose({
  className,
  children,
  render = <Button variant="ghost" size="icon-sm" />,
  ...props
}: ToastPrimitive.Close.Props) {
  const icons = useIcons()
  const CloseIcon = icons.x
  return (
    <ToastPrimitive.Close
      data-slot="toast-close"
      aria-label="Close toast"
      render={render}
      className={cn(
        "relative shrink-0 text-muted-foreground after:absolute after:-inset-2 after:content-[''] hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children ?? <CloseIcon />}
    </ToastPrimitive.Close>
  )
}

function ToastIcon({ type }: { type: string | undefined }) {
  let icon: ReactNode = null

  if (type === "success") icon = <IconDone aria-hidden="true" className="text-success" />
  if (type === "info") icon = <IconInfo aria-hidden="true" className="text-info" />
  if (type === "warning") {
    icon = <IconWarning aria-hidden="true" className="text-warning" />
  }
  if (type === "error") icon = <IconFailed aria-hidden="true" className="text-destructive" />
  if (type === "loading") icon = <Spinner aria-hidden="true" role={undefined} />

  if (!icon) return null

  return (
    <span
      data-slot="toast-icon"
      data-pxi-play
      className="flex shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
    >
      {icon}
    </span>
  )
}

function ToastList() {
  const { toasts } = ToastPrimitive.useToastManager()

  return toasts.map((toastItem) => (
    <Toast key={toastItem.id} toast={toastItem}>
      <ToastContent>
        <ToastIcon type={toastItem.type} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <ToastTitle />
          <ToastDescription />
        </div>
        <ToastAction />
        <ToastClose />
      </ToastContent>
    </Toast>
  ))
}

function Toaster({ children, toastManager = toast, ...props }: ToastPrimitive.Provider.Props) {
  return (
    <ToastProvider toastManager={toastManager} {...props}>
      {children}
      <ToastPortal>
        <ToastViewport>
          <ToastList />
        </ToastViewport>
      </ToastPortal>
    </ToastProvider>
  )
}

const createToastManager = ToastPrimitive.createToastManager
const useToastManager = ToastPrimitive.useToastManager

export {
  Toaster,
  Toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastPortal,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  createToastManager,
  toast,
  useToastManager,
}
