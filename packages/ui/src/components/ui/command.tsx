"use client"

import * as React from "react"
import { Command as CommandPrimitive } from "cmdk"
import { IconCheck } from "@pixilui/icons/react/check"
import { IconSearch } from "@pixilui/icons/react/search"

import { cn } from "../fluid/lib/utils"
import { KeyCaps } from "../fluid/lib/key-cap"
import { usePopupShape } from "../fluid/lib/shape-context"
import { typeClass, useSize } from "../fluid/lib/size-context"
import { ActiveRowHighlight } from "./active-row-highlight"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog"

function Command({ className, ...props }: React.ComponentProps<typeof CommandPrimitive>) {
  return (
    <CommandPrimitive
      data-slot="command"
      className={cn(
        "flex size-full flex-col overflow-hidden bg-transparent text-body text-foreground",
        className,
      )}
      {...props}
    />
  )
}

function CommandDialog({
  title = "Command Palette",
  description = "Search for a command to run...",
  children,
  className,
  showCloseButton = false,
  finalFocus,
  ...props
}: Omit<React.ComponentProps<typeof Dialog>, "children"> & {
  title?: string
  description?: string
  className?: string
  showCloseButton?: boolean
  finalFocus?: React.ComponentProps<typeof DialogContent>["finalFocus"]
  children: React.ReactNode
}) {
  return (
    <Dialog {...props}>
      <DialogContent
        size="lg"
        className={cn(
          "top-[max(12dvh,calc(50dvh-220px))] flex max-h-[min(440px,76dvh)] translate-y-0 flex-col gap-0 overflow-hidden p-0",
          className,
        )}
        showCloseButton={showCloseButton}
        finalFocus={finalFocus}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  const size = useSize()
  const compact = size.variant === "compact"
  return (
    <div
      data-slot="command-input-wrapper"
      className={cn(
        "group/command-input flex shrink-0 items-center border-b border-border/60",
        compact ? "h-10 gap-2 px-3" : "h-12 gap-2.5 px-4",
      )}
    >
      <IconSearch
        aria-hidden="true"
        className={cn(
          "shrink-0 text-muted-foreground transition-colors duration-80 group-focus-within/command-input:text-foreground",
          compact ? "size-3.5" : "size-4",
        )}
      />
      <CommandPrimitive.Input
        data-slot="command-input"
        className={cn(
          "min-w-0 flex-1 rounded-none bg-transparent font-[inherit] text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          typeClass("subtitle", compact ? "compact" : "default"),
          className,
        )}
        {...props}
      />
    </div>
  )
}

function CommandList({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List>) {
  const shape = usePopupShape()
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )
  return (
    <CommandPrimitive.List
      ref={setRef}
      data-slot="command-list"
      className={cn(
        "no-scrollbar relative max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto p-1 outline-none",
        className,
      )}
      {...props}
    >
      <ActiveRowHighlight
        containerRef={listRef}
        rowSelector="[cmdk-item]"
        activeSelector='[cmdk-item][aria-selected="true"]:not([aria-disabled="true"])'
        followPointer={false}
        className={shape.bg}
      />
      {children}
    </CommandPrimitive.List>
  )
}

function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn("px-3 py-6 text-center text-body text-muted-foreground", className)}
      {...props}
    />
  )
}

function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "text-foreground **:[[cmdk-group-items]]:flex **:[[cmdk-group-items]]:flex-col **:[[cmdk-group-items]]:gap-0.5 **:[[cmdk-group-heading]]:flex **:[[cmdk-group-heading]]:h-7 **:[[cmdk-group-heading]]:items-center **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:text-caption **:[[cmdk-group-heading]]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Separator>) {
  return (
    <CommandPrimitive.Separator
      data-slot="command-separator"
      className={cn("-mx-1 my-1 h-px bg-border/60", className)}
      {...props}
    />
  )
}

function hasShortcut(children: React.ReactNode): boolean {
  return React.Children.toArray(children).some(
    (child) => React.isValidElement(child) && child.type === CommandShortcut,
  )
}

function CommandItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item>) {
  const shape = usePopupShape()
  const size = useSize()
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      data-pxi
      className={cn(
        "group/command-item relative flex shrink-0 cursor-pointer items-center text-muted-foreground outline-hidden select-none",
        size.control,
        size.gap,
        size.itemPx,
        size.text,
        shape.item,
        "transition-colors duration-80",
        "data-[selected=true]:text-foreground data-[checked=true]:text-foreground data-[checked=true]:[font-variation-settings:'wght'_550]",
        "data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:transition-colors [&_svg]:duration-80 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      {hasShortcut(children) ? null : (
        <IconCheck
          aria-hidden="true"
          className="ml-auto opacity-0 group-data-[checked=true]/command-item:opacity-100"
        />
      )}
    </CommandPrimitive.Item>
  )
}

function CommandShortcut({ className, children, ...props }: React.ComponentProps<"span">) {
  if (typeof children === "string") {
    return (
      <KeyCaps
        data-slot="command-shortcut"
        keys={children}
        className={cn("ml-auto", className)}
        {...props}
      />
    )
  }
  return (
    <span
      data-slot="command-shortcut"
      className={cn("ml-auto text-caption text-muted-foreground", className)}
      {...props}
    >
      {children}
    </span>
  )
}

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
}
