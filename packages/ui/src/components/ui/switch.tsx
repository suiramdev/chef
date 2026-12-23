"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { animate, motion, useMotionValue, type Transition } from "motion/react"
import { useEffect, useRef, useState } from "react"
import { omit } from "../fluid/lib/omit"
import { useShape } from "../fluid/lib/shape-context"
import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"

const METRICS = {
  default: {
    trackWidth: 34,
    trackHeight: 20,
    thumbSize: 16,
    pillExtend: 2,
    pressExtend: 4,
    pressShrink: 4,
  },
  sm: {
    trackWidth: 28,
    trackHeight: 16,
    thumbSize: 12,
    pillExtend: 2,
    pressExtend: 3,
    pressShrink: 3,
  },
} as const

const THUMB_OFFSET = 2
const DRAG_DEAD_ZONE = 2

const MOTION_OWNED_HANDLERS = [
  "onDrag",
  "onDragStart",
  "onDragEnd",
  "onAnimationStart",
  "onAnimationEnd",
  "onAnimationIteration",
] as const

function Switch({
  className,
  size = "default",
  checked: checkedProp,
  defaultChecked = false,
  onCheckedChange,
  thumbTransition,
  onPointerEnter,
  onPointerLeave,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onClick,
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
  thumbTransition?: Transition
}) {
  const [uncontrolled, setUncontrolled] = useState(defaultChecked)
  const checked = checkedProp ?? uncontrolled
  const inert = Boolean(props.disabled || props.readOnly)
  const sharp = useShape().variant === "sharp"
  const m = METRICS[size]
  const thumbTravel = m.trackWidth - m.thumbSize - THUMB_OFFSET * 2
  const settle = thumbTransition ?? spring.moderate

  const [hovered, setHovered] = useState(false)
  const [pressed, setPressed] = useState(false)
  const hasMounted = useRef(false)
  const dragging = useRef(false)
  const keepAfterDrag = useRef(false)
  const pointerStart = useRef<{ clientX: number; originX: number } | null>(null)

  const thumbWidth = pressed
    ? m.thumbSize + m.pressExtend
    : hovered
      ? m.thumbSize + m.pillExtend
      : m.thumbSize
  const thumbHeight = pressed ? m.thumbSize - m.pressShrink : m.thumbSize
  const thumbY = pressed ? THUMB_OFFSET + m.pressShrink / 2 : THUMB_OFFSET
  const extraWidth = thumbWidth - m.thumbSize
  const thumbX = checked ? THUMB_OFFSET + thumbTravel - extraWidth : THUMB_OFFSET
  const restX = checked ? THUMB_OFFSET + thumbTravel : THUMB_OFFSET
  const dragMax = m.trackWidth - THUMB_OFFSET - (m.thumbSize + m.pressExtend)

  const motionX = useMotionValue(thumbX)

  useEffect(() => {
    hasMounted.current = true
  }, [])

  useEffect(() => {
    if (dragging.current) return
    if (!hasMounted.current) {
      motionX.set(thumbX)
      return
    }
    const controls = animate(motionX, thumbX, settle)
    return () => controls.stop()
  }, [thumbX, motionX, settle])

  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      checked={checkedProp}
      defaultChecked={defaultChecked}
      onCheckedChange={(next, eventDetails) => {
        onCheckedChange?.(next, eventDetails)
        if (eventDetails.isCanceled) return
        if (checkedProp === undefined) setUncontrolled(next)
      }}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 cursor-pointer touch-none items-center outline-none select-none",
        sharp ? "rounded-none" : "rounded-full",
        "transition-colors duration-80",
        "bg-accent hover:bg-[color-mix(in_oklab,var(--accent),rgb(var(--overlay))_10%)]",
        "data-checked:bg-fluid-accent data-checked:hover:bg-[color-mix(in_oklab,var(--fluid-accent),black_8%)]",
        "after:absolute after:-inset-x-3 after:-inset-y-2",
        "focus-visible:ring-1 focus-visible:ring-[color:var(--focus-ring)] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        "group-has-[:focus-visible]/field-label:ring-0",
        "aria-invalid:ring-1 aria-invalid:ring-destructive aria-invalid:ring-offset-2 aria-invalid:ring-offset-background",
        "data-[size=default]:h-5 data-[size=default]:w-[34px] data-[size=sm]:h-4 data-[size=sm]:w-7",
        "data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className,
      )}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && !inert) setHovered(true)
        onPointerEnter?.(event)
      }}
      onPointerLeave={(event) => {
        setHovered(false)
        onPointerLeave?.(event)
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        if (inert) return
        if (event.pointerType === "mouse" && event.button !== 0) return
        setPressed(true)
        dragging.current = false
        keepAfterDrag.current = false
        pointerStart.current = {
          clientX: event.clientX,
          originX: checked ? dragMax : THUMB_OFFSET,
        }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event)
        if (!pointerStart.current) return
        const delta = event.clientX - pointerStart.current.clientX
        if (!dragging.current) {
          if (Math.abs(delta) < DRAG_DEAD_ZONE) return
          dragging.current = true
          motionX.stop()
        }
        const rawX = pointerStart.current.originX + delta
        motionX.set(Math.max(THUMB_OFFSET, Math.min(dragMax, rawX)))
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event)
        if (!pointerStart.current) return
        pointerStart.current = null
        setPressed(false)
        if (!dragging.current) return
        dragging.current = false
        const shouldBeOn = motionX.get() > (THUMB_OFFSET + dragMax) / 2
        if (shouldBeOn === checked) {
          keepAfterDrag.current = true
          animate(motionX, restX, settle)
          requestAnimationFrame(() => {
            keepAfterDrag.current = false
          })
        }
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event)
        if (!pointerStart.current) return
        pointerStart.current = null
        setPressed(false)
        if (!dragging.current) return
        dragging.current = false
        animate(motionX, restX, settle)
      }}
      onClick={(event) => {
        if (keepAfterDrag.current) {
          keepAfterDrag.current = false
          event.preventBaseUIHandler()
          event.preventDefault()
          return
        }
        onClick?.(event)
      }}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        render={(thumbProps) => {
          const { style, ...rest } = omit(thumbProps, MOTION_OWNED_HANDLERS)
          return (
            <motion.span
              {...rest}
              className={cn(
                "pointer-events-none absolute top-0 left-0 block bg-white shadow-sm",
                sharp ? "rounded-none" : "rounded-full",
              )}
              initial={false}
              style={{ ...style, x: motionX }}
              animate={{ y: thumbY, width: thumbWidth, height: thumbHeight }}
              transition={hasMounted.current ? settle : { duration: 0 }}
            />
          )
        }}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
