"use client"

import type { CSSProperties, ReactNode } from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { IconDone } from "@pixilui/icons/react/done"
import { IconFailed } from "@pixilui/icons/react/failed"
import { IconInfo } from "@pixilui/icons/react/info"
import { IconWarning } from "@pixilui/icons/react/warning"

import { useIcons } from "../fluid/lib/icon-context"
import { useShape } from "../fluid/lib/shape-context"
import { useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"
import { springTimingVars } from "./css-spring"
import { Spinner } from "./spinner"

const TOAST_OFFSET = 3

const TOAST_SURFACE: Record<number, string> = {
  1: "bg-surface-1! shadow-surface-1!",
  2: "bg-surface-2! shadow-surface-2!",
  3: "bg-surface-3! shadow-surface-3!",
  4: "bg-surface-4! shadow-surface-4!",
  5: "bg-surface-5! shadow-surface-5!",
  6: "bg-surface-6! shadow-surface-6!",
  7: "bg-surface-7! shadow-surface-7!",
  8: "bg-surface-8! shadow-surface-8!",
}

const toasterTiming = springTimingVars(spring.moderate)

function resolveTheme(theme: string | undefined): ToasterProps["theme"] {
  if (theme === "light" || theme === "dark") return theme
  return "system"
}

function ToastGlyph({ children }: { children: ReactNode }) {
  return (
    <span data-pxi-play className="inline-flex">
      {children}
    </span>
  )
}

const Toaster = ({ style, toastOptions, ...props }: ToasterProps) => {
  const { theme } = useTheme()
  const icons = useIcons()
  const CloseIcon = icons.x
  const shape = useShape()
  const sizeClasses = useSize()
  const level = Math.min(useSurface() + TOAST_OFFSET, 8)
  const toasterStyle: CSSProperties & Record<`--${string}`, string> = {
    ...toasterTiming,
    "--normal-bg": `var(--surface-${level})`,
    "--normal-text": "var(--foreground)",
    "--normal-border": "transparent",
    "--border-radius": `${shape.containerRadius}px`,
    ...style,
  }

  return (
    <Sonner
      theme={resolveTheme(theme)}
      className="toaster group"
      icons={{
        success: <ToastGlyph><IconDone className="size-4 text-success" /></ToastGlyph>,
        info: <ToastGlyph><IconInfo className="size-4 text-info" /></ToastGlyph>,
        warning: <ToastGlyph><IconWarning className="size-4 text-warning" /></ToastGlyph>,
        error: <ToastGlyph><IconFailed className="size-4 text-destructive" /></ToastGlyph>,
        loading: <Spinner aria-hidden="true" role={undefined} className="size-4" />,
        close: <CloseIcon size={12} />,
      }}
      style={toasterStyle}
      toastOptions={{
        ...toastOptions,
        classNames: {
          ...toastOptions?.classNames,
          toast: cn(
            "cn-toast border-transparent!",
            TOAST_SURFACE[level],
            "[transition-duration:var(--fluid-enter-duration)]! [transition-timing-function:var(--fluid-enter-ease)]!",
            "data-[removed=true]:[transition-duration:var(--fluid-exit-duration)]! data-[removed=true]:[transition-timing-function:ease-out]!",
            "motion-reduce:[transition-property:opacity]!",
            toastOptions?.classNames?.toast,
          ),
          title: cn(
            sizeClasses.type.subtitle,
            "font-[550]! text-foreground",
            toastOptions?.classNames?.title,
          ),
          description: cn(
            sizeClasses.type.body,
            "text-muted-foreground!",
            toastOptions?.classNames?.description,
          ),
          closeButton: cn(
            "border-transparent! bg-(--normal-bg)! text-muted-foreground! shadow-surface-2! hover:text-foreground! focus-visible:ring-1! focus-visible:ring-ring!",
            toastOptions?.classNames?.closeButton,
          ),
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
