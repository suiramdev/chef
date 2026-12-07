import type { ComponentProps } from "react"
import { IconPan } from "@central-icons-react/round-filled-radius-3-stroke-2/IconPan"
import { cn } from "cn"

// Chef's loading indicator: the pan tosses its contents (animation in styles/globals.css, still under reduced motion).
function Spinner({ className, ...props }: ComponentProps<typeof IconPan>) {
  return (
    <IconPan
      data-slot="spinner"
      role="status"
      aria-hidden={false}
      aria-label="Loading"
      mode="raw"
      className={cn("size-4 shrink-0 overflow-visible", className)}
      {...props}
    />
  )
}

export { Spinner }
