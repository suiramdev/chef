import { type ComponentProps, useLayoutEffect, useRef } from "react"
import { cn } from "../fluid/lib/utils"

type SpeckState = "idle" | "busy" | "unread" | "attention"

const ring = "M12 2.75A9.25 9.25 0 1 1 12 21.25A9.25 9.25 0 1 1 12 2.75Z"

function SpeckGlyph({ state }: { state: SpeckState }) {
  const glyph = useRef<SVGSVGElement>(null)

  useLayoutEffect(() => {
    if (state !== "busy") return
    for (const animation of glyph.current?.getAnimations({ subtree: true }) ?? [])
      if (animation instanceof CSSAnimation) animation.startTime = 0
  }, [state])

  return (
    <svg
      ref={glyph}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
      data-state={state}
      className="speck"
    >
      <path className="speck-track" d={ring} />
      <g className="speck-turn">
        <path className="speck-arc" pathLength="1" d={ring} />
      </g>
      <path className="speck-dot" d="M12 12L12.01 12" />
    </svg>
  )
}

function Speck({
  state,
  label,
  className,
  ...props
}: Omit<ComponentProps<"span">, "children" | "color"> & {
  state: SpeckState
  label?: string
}) {
  const named = label ? { role: "img", "aria-label": label } : { "aria-hidden": true }

  return (
    <span
      {...props}
      {...named}
      data-slot="speck"
      data-state={state}
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center",
        (state === "busy" || state === "unread") && "text-foreground",
        state === "attention" && "text-diff-modified-foreground",
        className
      )}
    >
      <SpeckGlyph state={state} />
    </span>
  )
}

export { Speck, SpeckGlyph, type SpeckState }
