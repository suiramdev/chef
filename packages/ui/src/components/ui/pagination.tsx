"use client"

import * as React from "react"
import { IconBack } from "@pixilui/icons/react/back"
import { IconForward } from "@pixilui/icons/react/forward"
import { IconMore } from "@pixilui/icons/react/more"

import { FluidHoverHighlight } from "../fluid/fluid-hover-highlight"
import { useFluidHover } from "../fluid/hooks/use-fluid-hover"
import { fontWeights } from "../fluid/lib/font-weight"
import { useShape } from "../fluid/lib/shape-context"
import { useSize } from "../fluid/lib/size-context"
import { cn } from "../fluid/lib/utils"
import { Button, type ButtonSize } from "./button"

const TARGET_ATTR = "data-pagination-target"

function isTargetDisabled(element: HTMLElement) {
  return element.getAttribute("aria-disabled") === "true"
}

function Pagination({
  className,
  ref,
  children,
  onMouseMove,
  onMouseEnter,
  onMouseLeave,
  ...props
}: React.ComponentProps<"nav">) {
  const navRef = React.useRef<HTMLElement | null>(null)
  const shape = useShape()
  const hover = useFluidHover(navRef, {
    axis: "x",
    gapClick: false,
    isItemDisabled: isTargetDisabled,
  })
  const { registerItem } = hover
  const registered = React.useRef<HTMLElement[]>([])

  React.useLayoutEffect(() => {
    const nav = navRef.current
    if (!nav) return
    const next = Array.from(nav.querySelectorAll<HTMLElement>(`[${TARGET_ATTR}]`))
    const previous = registered.current
    for (let i = next.length; i < previous.length; i++) registerItem(i, null)
    next.forEach((element, i) => {
      if (previous[i] !== element) registerItem(i, element)
    })
    registered.current = next
  })

  const setRef = React.useCallback(
    (node: HTMLElement | null) => {
      navRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )

  return (
    <nav
      ref={setRef}
      role="navigation"
      aria-label="pagination"
      data-slot="pagination"
      className={cn("relative mx-auto flex w-full justify-center", className)}
      onMouseMove={(event) => {
        onMouseMove?.(event)
        hover.handlers.onMouseMove(event)
      }}
      onMouseEnter={(event) => {
        onMouseEnter?.(event)
        hover.handlers.onMouseEnter()
      }}
      onMouseLeave={(event) => {
        onMouseLeave?.(event)
        hover.handlers.onMouseLeave()
      }}
      {...props}
    >
      <FluidHoverHighlight hover={hover} className={shape.button} />
      {children}
    </nav>
  )
}

function PaginationContent({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn("flex items-center gap-0.5", className)}
      {...props}
    />
  )
}

function PaginationItem({ ...props }: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />
}

type PaginationLinkProps = {
  isActive?: boolean
  size?: ButtonSize | null
} & React.ComponentProps<"a">

function PaginationLink({
  className,
  isActive,
  size = "icon",
  style,
  children,
  ...props
}: PaginationLinkProps) {
  return (
    <Button
      variant={isActive ? "outline" : "ghost"}
      size={size}
      className={cn(
        "transition-[color,font-variation-settings] duration-80",
        !isActive && "[&>[data-slot=button-surface]]:hidden",
        "data-[fluid-hover-active]:text-foreground",
        isActive && "text-foreground",
        className,
      )}
      style={{
        fontVariationSettings: isActive ? fontWeights.semibold : fontWeights.normal,
        ...style,
      }}
      nativeButton={false}
      render={
        <a
          aria-current={isActive ? "page" : undefined}
          data-slot="pagination-link"
          data-active={isActive}
          {...{ [TARGET_ATTR]: "" }}
          {...props}
        />
      }
    >
      {children}
    </Button>
  )
}

function PaginationPrevious({
  className,
  text = "Previous",
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  return (
    <PaginationLink
      aria-label="Go to previous page"
      size="default"
      className={className}
      {...props}
    >
      <IconBack data-icon="inline-start" />
      <span className="hidden sm:block">{text}</span>
    </PaginationLink>
  )
}

function PaginationNext({
  className,
  text = "Next",
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  return (
    <PaginationLink aria-label="Go to next page" size="default" className={className} {...props}>
      <span className="hidden sm:block">{text}</span>
      <IconForward data-icon="inline-end" />
    </PaginationLink>
  )
}

function PaginationEllipsis({ className, ...props }: React.ComponentProps<"span">) {
  const sizeClasses = useSize()
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn(
        "flex items-center justify-center text-muted-foreground",
        sizeClasses.variant === "compact"
          ? "size-7 [&_svg:not([class*='size-'])]:size-3.5"
          : "size-9 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <IconMore />
      <span className="sr-only">More pages</span>
    </span>
  )
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
}
