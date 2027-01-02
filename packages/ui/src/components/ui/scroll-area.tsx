"use client"

import { ScrollArea as ScrollAreaPrimitive } from "@base-ui/react/scroll-area"
import { createContext, useContext } from "react"
import { useTouchPrimary } from "../fluid/hooks/use-touch-primary"
import { useShape } from "../fluid/lib/shape-context"
import { cn } from "../fluid/lib/utils"

const ScrollAreaTouchContext = createContext(false)

function ScrollArea({
  className,
  children,
  viewportProps,
  focusRing = "outside",
  fade = false,
  ...props
}: ScrollAreaPrimitive.Root.Props & {
  viewportProps?: Omit<ScrollAreaPrimitive.Viewport.Props, "className">
  focusRing?: "outside" | "inset"
  fade?: boolean
}) {
  const isTouch = useTouchPrimary()

  return (
    <ScrollAreaTouchContext.Provider value={isTouch}>
      <ScrollAreaPrimitive.Root
        data-slot="scroll-area"
        className={cn("relative", fade && "scroll-divider", className)}
        {...props}
      >
        <ScrollAreaPrimitive.Viewport
          {...viewportProps}
          data-slot="scroll-area-viewport"
          className={cn(
            "size-full overscroll-contain rounded-[inherit]",
            focusRing === "inset" && "focus-visible:-outline-offset-1",
            fade && "scroll-fade",
          )}
        >
          {children}
        </ScrollAreaPrimitive.Viewport>
        <ScrollBar />
        <ScrollAreaPrimitive.Corner />
      </ScrollAreaPrimitive.Root>
    </ScrollAreaTouchContext.Provider>
  )
}

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: ScrollAreaPrimitive.Scrollbar.Props) {
  const isTouch = useContext(ScrollAreaTouchContext)
  const shape = useShape()

  if (isTouch) return null

  return (
    <ScrollAreaPrimitive.Scrollbar
      data-slot="scroll-area-scrollbar"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "group/scrollbar absolute z-20 flex touch-none select-none",
        "opacity-0 transition-opacity delay-160 duration-120 ease-out",
        "data-hovering:opacity-100 data-hovering:delay-0 data-hovering:duration-160",
        "data-scrolling:opacity-100 data-scrolling:delay-0 data-scrolling:duration-160",
        orientation === "vertical" && "top-0 right-0 h-full w-2.5",
        orientation === "horizontal" && "bottom-0 left-0 h-2.5 w-full flex-col",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.Thumb
        data-slot="scroll-area-thumb"
        className={cn(
          "relative bg-[rgb(var(--overlay)/0.08)] transition-[background-color,width,height] duration-160 ease-in-out",
          "group-hover/scrollbar:bg-[rgb(var(--overlay)/0.12)] active:bg-[rgb(var(--overlay)/0.16)]!",
          shape.bg,
          orientation === "vertical" &&
            "mx-auto my-1 h-(--scroll-area-thumb-height) w-1 -translate-x-0.5 group-hover/scrollbar:w-1.5",
          orientation === "horizontal" &&
            "mx-1 my-auto h-1 w-(--scroll-area-thumb-width) -translate-y-0.5 group-hover/scrollbar:h-1.5",
        )}
      />
    </ScrollAreaPrimitive.Scrollbar>
  )
}

export { ScrollArea, ScrollBar }
