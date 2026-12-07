import type { ComponentProps, CSSProperties } from "react"
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader"
import { IconPan } from "@central-icons-react/round-filled-radius-3-stroke-2/IconPan"
import { cn } from "cn"

const offset = (period: number) => `-${Date.now() % period}ms`

// Chef's loading indicator: the pan tosses its contents (animation in styles/globals.css, still under reduced motion).
function Spinner({ className, style, ...props }: ComponentProps<typeof IconPan>) {
  return (
    <IconPan
      data-slot="spinner"
      role="status"
      aria-hidden={false}
      aria-label="Loading"
      mode="raw"
      className={cn("size-4 shrink-0 overflow-visible", className)}
      // SAFETY: React's CSSProperties has no custom properties; --spinner-offset puts every pan on the wall clock so they toss in phase.
      style={{ "--spinner-offset": offset(1400), ...style } as CSSProperties}
      {...props}
    />
  )
}

function SpinningLoader({ className, style, ...props }: ComponentProps<typeof IconLoader>) {
  return (
    <IconLoader
      className={cn("motion-safe:animate-spin", className)}
      style={{ animationDelay: offset(1000), ...style }}
      {...props}
    />
  )
}

export { Spinner, SpinningLoader }
