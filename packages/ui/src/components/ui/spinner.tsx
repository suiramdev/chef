import type { ComponentProps } from "react"
import { cn } from "../fluid/lib/utils"

import { SpeckGlyph } from "./speck"

function Spinner({ className, ...props }: Omit<ComponentProps<"span">, "children">) {
  return (
    <span
      role="status"
      aria-label="Loading"
      data-slot="spinner"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center text-foreground in-[button]:text-current",
        className
      )}
      {...props}
    >
      <SpeckGlyph state="busy" />
    </span>
  )
}

function LoadingText({ className, children, ...props }: ComponentProps<"span">) {
  return (
    <span
      data-slot="loading-text"
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 text-muted-foreground",
        className
      )}
      {...props}
    >
      <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
      <span className="min-w-0">{children}</span>
    </span>
  )
}

export { LoadingText, Spinner }
