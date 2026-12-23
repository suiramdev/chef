"use client"

import * as React from "react"
import { IconArrowRight } from "@pixilui/icons/react/arrow-right"
import { IconDisclosure } from "@pixilui/icons/react/disclosure"

import { cn } from "../fluid/lib/utils"
import { AgentFold, AgentFoldPanel, AgentFoldTrigger } from "./agent-fold"

function AgentExchange({ className, ...props }: React.ComponentProps<typeof AgentFold>) {
  return (
    <AgentFold
      data-slot="agent-exchange"
      className={cn("w-full min-w-0 text-body", className)}
      {...props}
    />
  )
}

function AgentExchangeTrigger({
  avatars,
  className,
  children,
  ...props
}: React.ComponentProps<typeof AgentFoldTrigger> & { avatars?: React.ReactNode }) {
  return (
    <AgentFoldTrigger
      data-slot="agent-exchange-trigger"
      className={cn(
        "group/trigger flex min-h-7 max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-md text-left text-body text-muted-foreground outline-none transition-colors duration-80 hover:text-foreground aria-expanded:text-foreground focus-visible:ring-1 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      {avatars != null ? (
        <span
          aria-hidden="true"
          data-slot="agent-exchange-avatars"
          className="flex shrink-0 items-center -space-x-1.5 *:size-4 *:shrink-0 *:rounded-full *:ring-2 *:ring-background"
        >
          {avatars}
        </span>
      ) : null}
      <span data-slot="agent-exchange-summary" className="min-w-0 truncate">
        {children}
      </span>
      <IconDisclosure className="size-4 shrink-0 text-muted-foreground transition-colors duration-80 group-hover/trigger:text-foreground group-aria-expanded/trigger:text-foreground" />
    </AgentFoldTrigger>
  )
}

function AgentExchangeContent({
  className,
  children,
  "aria-label": label,
  ...props
}: React.ComponentProps<typeof AgentFoldPanel>) {
  return (
    <AgentFoldPanel data-slot="agent-exchange-content" className={className} {...props}>
      <ol aria-label={label} className="mt-2 ms-2 min-w-0 space-y-3 border-s border-border ps-3.5">
        {children}
      </ol>
    </AgentFoldPanel>
  )
}

function AgentExchangeMessage({
  avatar,
  sender,
  recipient,
  time,
  className,
  children,
  ...props
}: React.ComponentProps<"li"> & {
  avatar?: React.ReactNode
  sender: React.ReactNode
  recipient?: React.ReactNode
  time?: React.ReactNode
}) {
  return (
    <li data-slot="agent-exchange-message" className={cn("min-w-0", className)} {...props}>
      <div className="flex min-h-5 min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-muted-foreground">
        {avatar != null ? (
          <span aria-hidden="true" className="inline-flex size-4 shrink-0 *:size-full">
            {avatar}
          </span>
        ) : null}
        <span
          data-slot="agent-exchange-sender"
          className="min-w-0 font-medium wrap-anywhere text-foreground"
        >
          {sender}
        </span>
        {recipient != null ? (
          <>
            <IconArrowRight aria-hidden="true" className="size-3 shrink-0" />
            <span className="sr-only">to</span>
            <span
              data-slot="agent-exchange-recipient"
              className="min-w-0 font-medium wrap-anywhere text-foreground"
            >
              {recipient}
            </span>
          </>
        ) : null}
        {time != null ? (
          <span className="shrink-0 tabular-nums before:me-1.5 before:text-muted-foreground/50 before:content-['·']">
            {time}
          </span>
        ) : null}
      </div>
      {children != null ? (
        <div
          data-slot="agent-exchange-message-content"
          className="mt-1 min-w-0 space-y-2 text-body text-foreground/90 wrap-anywhere"
        >
          {children}
        </div>
      ) : null}
    </li>
  )
}

export { AgentExchange, AgentExchangeContent, AgentExchangeMessage, AgentExchangeTrigger }
