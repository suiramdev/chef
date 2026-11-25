import * as React from "react"
import { cn } from "cn"

import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

type MessageMentionProps = Omit<
  React.ComponentProps<"span">,
  "title" | "children"
> & {
  icon?: React.ReactNode
  avatar?: React.ReactNode
  title?: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
}

function MessageMention({
  className,
  icon,
  avatar,
  title,
  description,
  children,
  ...props
}: MessageMentionProps) {
  const hasTooltip = title != null || description != null

  const mention = (
    <span
      data-slot="message-mention"
      tabIndex={hasTooltip ? 0 : undefined}
      className={cn(
        "inline-flex max-w-full items-baseline gap-1 rounded-sm align-baseline font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-primary-foreground",
        className
      )}
      {...props}
    >
      {avatar != null ? (
        <span
          data-slot="message-mention-avatar"
          aria-hidden="true"
          className="mt-[calc((1lh-1.25em)/2)] inline-flex size-[1.25em] shrink-0 self-start *:size-full"
        >
          {avatar}
        </span>
      ) : icon != null ? (
        <span
          data-slot="message-mention-icon"
          aria-hidden="true"
          className="mt-[calc((1lh-1.0625em)/2)] inline-flex size-[1.0625em] shrink-0 self-start [&_svg]:pointer-events-none [&_svg]:size-full"
        >
          {icon}
        </span>
      ) : null}
      <span data-slot="message-mention-label" className="min-w-0 wrap-anywhere">
        {children}
      </span>
      {description != null ? (
        <span className="sr-only">, {description}</span>
      ) : null}
    </span>
  )

  if (!hasTooltip) return mention

  return (
    <Tooltip>
      <TooltipTrigger render={mention} />
      <TooltipContent className="max-w-sm flex-col items-start gap-0.5">
        {title != null ? <span className="font-medium">{title}</span> : null}
        {description != null ? (
          <span className="wrap-anywhere opacity-80">{description}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}

export { MessageMention, type MessageMentionProps }
