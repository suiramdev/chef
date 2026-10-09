"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp"
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall"
import { IconStop } from "@central-icons-react/round-filled-radius-3-stroke-2/IconStop"
import { cn } from "cn"

import { Separator } from "./separator"
import { Spinner } from "./spinner"

function Composer({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        className: cn(
          "group/composer relative flex w-full flex-col rounded-3xl border border-border/80 bg-card/90 text-card-foreground shadow-lg shadow-black/5 backdrop-blur-md backdrop-saturate-150 motion-safe:transition-[border-color,box-shadow] dark:border-border dark:bg-input/20 dark:shadow-black/30",
          "has-[[data-slot=composer-input]:focus-visible]:border-ring/70 has-[[data-slot=composer-input]:focus-visible]:ring-3 has-[[data-slot=composer-input]:focus-visible]:ring-ring/15",
          "has-[[data-slot=composer-input]:disabled]:opacity-70",
          className
        ),
      },
      props
    ),
    state: { slot: "composer" },
  })
}

function ComposerInput({
  className,
  rows = 2,
  ...props
}: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="composer-input"
      rows={rows}
      className={cn(
        "field-sizing-content block max-h-72 min-h-16 w-full resize-none overflow-y-auto bg-transparent px-4 pt-4 pb-2 text-base leading-relaxed text-card-foreground outline-none placeholder:text-muted-foreground/70 disabled:cursor-not-allowed md:text-sm",
        className
      )}
      {...props}
    />
  )
}

function ComposerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer"
      className={cn(
        "flex min-h-12 items-center justify-between gap-2 px-2.5 pb-2.5",
        className
      )}
      {...props}
    />
  )
}

function ComposerFooterStart({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer-start"
      className={cn(
        "flex min-w-0 flex-1 flex-wrap items-center gap-0.5",
        className
      )}
      {...props}
    />
  )
}

function ComposerFooterEnd({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer-end"
      className={cn("flex shrink-0 items-center gap-1.5", className)}
      {...props}
    />
  )
}

type ComposerControlProps = useRender.ComponentProps<"button"> & {
  icon?: React.ReactNode
  chevron?: boolean
}

function ComposerControl({
  className,
  render,
  icon,
  chevron = false,
  children,
  ...props
}: ComposerControlProps) {
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        type: "button",
        className: cn(
          "inline-flex h-7 max-w-64 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-transparent px-2 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none select-none motion-safe:transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 dark:hover:bg-muted/60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
          className
        ),
        children: (
          <>
            {icon ? (
              <span
                data-slot="composer-control-icon"
                aria-hidden="true"
                className="inline-flex shrink-0 items-center text-card-foreground/80"
              >
                {icon}
              </span>
            ) : null}
            <span data-slot="composer-control-label" className="truncate">
              {children}
            </span>
            {chevron ? (
              <IconChevronDownSmall
                aria-hidden="true"
                data-slot="composer-control-chevron"
                className="-ms-0.5 -me-1 size-4 opacity-60"
              />
            ) : null}
          </>
        ),
      },
      props
    ),
    state: { slot: "composer-control" },
  })
}

function ComposerControlSeparator({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Separator>, "orientation">) {
  return (
    <Separator
      orientation="vertical"
      data-slot="composer-control-separator"
      className={cn("mx-1 h-4 data-vertical:self-center", className)}
      {...props}
    />
  )
}

type ComposerSubmitProps = Omit<
  React.ComponentProps<"button">,
  "type" | "children" | "aria-label"
> & {
  mode?: "send" | "stop"
  label: string
  busy?: boolean
  onStop?: () => void
}

function ComposerSubmit({
  className,
  mode = "send",
  label,
  busy = false,
  disabled = false,
  onStop,
  onClick,
  ...props
}: ComposerSubmitProps) {
  const stop = mode === "stop"
  return (
    <button
      data-slot="composer-submit"
      data-mode={mode}
      type={stop ? "button" : "submit"}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={(event) => {
        onClick?.(event)
        if (stop && !event.defaultPrevented) onStop?.()
      }}
      className={cn(
        "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm outline-none motion-safe:transition-[background-color,opacity,transform] hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:pointer-events-none disabled:opacity-40 data-[mode=stop]:bg-foreground data-[mode=stop]:text-background data-[mode=stop]:hover:bg-foreground/85 motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {busy ? (
        <Spinner aria-hidden="true" role={undefined} className="size-4" />
      ) : stop ? (
        <IconStop aria-hidden="true" className="size-3.5" />
      ) : (
        <IconArrowUp aria-hidden="true" className="size-4.5" />
      )}
    </button>
  )
}

export {
  Composer,
  ComposerControl,
  ComposerControlSeparator,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerInput,
  ComposerSubmit,
}
export type { ComposerControlProps, ComposerSubmitProps }
