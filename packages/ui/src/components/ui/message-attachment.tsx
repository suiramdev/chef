import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "cn"

import { Spinner } from "./spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

type MessageAttachmentProps = Omit<
  useRender.ComponentProps<"span">,
  "children"
> & {
  name: string
  meta?: React.ReactNode
  media?: React.ReactNode
  pending?: boolean
  preview?: React.ReactNode
}

function MessageAttachment({
  className,
  render,
  name,
  meta,
  media,
  pending = false,
  preview,
  ...props
}: MessageAttachmentProps) {
  const hasPreview = preview != null && !pending

  const attachment = useRender({
    defaultTagName: "span",
    render,
    state: { slot: "message-attachment", pending },
    props: mergeProps<"span">(
      {
        "aria-busy": pending || undefined,
        tabIndex: hasPreview && render == null ? 0 : undefined,
        className: cn(
          "inline-flex max-w-full min-h-5.5 items-baseline gap-1.5 rounded-md border border-border bg-background py-px ps-px pe-2 text-start align-baseline text-sm leading-5 font-normal text-foreground outline-none transition-colors duration-150 ease-out focus-visible:ring-3 focus-visible:ring-ring/50 data-pending:text-muted-foreground [&:is(button,a)]:cursor-pointer [&:is(button,a)]:hover:border-foreground/30",
          className
        ),
        children: (
          <>
            <span
              data-slot="message-attachment-media"
              aria-hidden="true"
              className="mt-px inline-flex size-4.5 shrink-0 self-start items-center justify-center overflow-hidden rounded-sm bg-muted text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-3.5 *:[img]:size-full *:[img]:object-cover *:[img]:outline *:[img]:-outline-offset-1 *:[img]:outline-black/10 dark:*:[img]:outline-white/10"
            >
              {pending ? (
                <Spinner aria-hidden="true" role={undefined} className="size-3" />
              ) : (
                media
              )}
            </span>
            <span
              data-slot="message-attachment-name"
              className="min-w-0 wrap-anywhere"
            >
              {name}
            </span>
            {meta != null ? (
              <span
                data-slot="message-attachment-meta"
                className="shrink-0 text-xs text-muted-foreground tabular-nums"
              >
                {meta}
              </span>
            ) : null}
          </>
        ),
      },
      props
    ),
  })

  if (!hasPreview) return attachment

  return (
    <Tooltip>
      <TooltipTrigger render={attachment} />
      <TooltipContent className="max-w-xs flex-col items-stretch gap-1.5 p-1.5">
        <span
          data-slot="message-attachment-preview"
          className="flex justify-center overflow-hidden rounded-sm *:[img]:max-h-48 *:[img]:max-w-full *:[img]:object-contain"
        >
          {preview}
        </span>
        <span className="px-1 pb-0.5 wrap-anywhere">
          {name}
          {meta != null ? <span className="opacity-80"> · {meta}</span> : null}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

export { MessageAttachment, type MessageAttachmentProps }
