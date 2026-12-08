import type { ComponentProps } from "react"
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader"
import { IconPan } from "@central-icons-react/round-filled-radius-3-stroke-2/IconPan"
import { cn } from "cn"

const onDocumentTimeline = (element: Element | null) => {
  for (const animation of element?.getAnimations({ subtree: true }) ?? []) animation.startTime = 0
}

// Chef's loading indicator: the pan tosses its contents (animation in styles/globals.css, still under reduced motion).
function Spinner({ className, ...props }: Omit<ComponentProps<typeof IconPan>, "ref">) {
  return (
    <IconPan
      data-slot="spinner"
      role="status"
      aria-hidden={false}
      aria-label="Loading"
      mode="raw"
      className={cn(
        "size-4 shrink-0 overflow-visible text-muted-foreground in-[button]:text-current",
        className
      )}
      {...props}
      ref={onDocumentTimeline}
    />
  )
}

function SpinningLoader({ className, ...props }: Omit<ComponentProps<typeof IconLoader>, "ref">) {
  return (
    <IconLoader
      className={cn("motion-safe:animate-spin", className)}
      {...props}
      ref={onDocumentTimeline}
    />
  )
}

export { Spinner, SpinningLoader }
