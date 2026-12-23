"use client"

import * as React from "react"
import { OTPInput, OTPInputContext } from "input-otp"
import { motion } from "motion/react"
import { IconMinus } from "@pixilui/icons/react/minus"

import { fontWeights } from "../fluid/lib/font-weight"
import { useShape, type ShapeVariant } from "../fluid/lib/shape-context"
import { useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"

const slotCorners: Record<ShapeVariant, string> = {
  pill: "first:rounded-l-[20px] last:rounded-r-[20px]",
  rounded: "first:rounded-l-lg last:rounded-r-lg",
  sharp: "first:rounded-l-[1px] last:rounded-r-[1px]",
}

function InputOTP({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<typeof OTPInput> & {
  containerClassName?: string
}) {
  const sizeClasses = useSize()
  return (
    <OTPInput
      data-slot="input-otp"
      containerClassName={cn(
        "cn-input-otp group/otp flex items-center has-disabled:opacity-50",
        sizeClasses.gap,
        containerClassName,
      )}
      spellCheck={false}
      className={cn("disabled:cursor-not-allowed", className)}
      {...props}
    />
  )
}

function InputOTPGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="input-otp-group" className={cn("flex items-center", className)} {...props} />
  )
}

function InputOTPSlot({
  index,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & {
  index: number
}) {
  const inputOTPContext = React.useContext(OTPInputContext)
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {}
  const shape = useShape()
  const sizeClasses = useSize()
  const compact = sizeClasses.variant === "compact"

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        "relative flex items-center justify-center border-y border-r border-border bg-transparent text-foreground tabular-nums outline-none first:border-l",
        "transition-[background-color,border-color,box-shadow] duration-80",
        compact ? "size-7" : "size-9",
        sizeClasses.type.body,
        slotCorners[shape.variant],
        "group-hover/otp:bg-hover",
        "aria-invalid:border-destructive/50",
        "data-[active=true]:z-10 data-[active=true]:border-foreground/40 data-[active=true]:ring-1 data-[active=true]:ring-ring",
        "data-[active=true]:aria-invalid:ring-destructive",
        className,
      )}
      style={{ fontVariationSettings: fontWeights.normal, ...style }}
      {...props}
    >
      {char}
      {hasFakeCaret && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <motion.div
            initial={{ opacity: 0, scaleY: 0.5 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={spring.fast}
            className="flex"
          >
            <div
              className={cn(
                "w-px animate-caret-blink bg-foreground motion-reduce:animate-none",
                compact ? "h-3.5" : "h-4",
              )}
            />
          </motion.div>
        </div>
      )}
    </div>
  )
}

function InputOTPSeparator({ className, ...props }: React.ComponentProps<"div">) {
  const sizeClasses = useSize()
  return (
    <div
      data-slot="input-otp-separator"
      className={cn(
        "flex items-center text-muted-foreground",
        sizeClasses.variant === "compact"
          ? "[&_svg:not([class*='size-'])]:size-3.5"
          : "[&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      role="separator"
      {...props}
    >
      <IconMinus />
    </div>
  )
}

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator }
