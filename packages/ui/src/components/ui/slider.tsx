import { Slider as SliderPrimitive } from "@base-ui/react/slider"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const sliderVariants = cva("", {
  variants: {
    size: {
      default: "",
      // Tall stepped track with tick marks, after the model picker's reasoning slider.
      lg: "",
    },
  },
  defaultVariants: { size: "default" },
})

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  step = 1,
  size = "default",
  getAriaValueText,
  ...props
}: SliderPrimitive.Root.Props &
  Pick<SliderPrimitive.Thumb.Props, "getAriaValueText"> &
  VariantProps<typeof sliderVariants>) {
  if (size === "lg") {
    return (
      <SteppedSlider
        className={className}
        defaultValue={defaultValue}
        value={value}
        min={min}
        max={max}
        step={step}
        getAriaValueText={getAriaValueText}
        {...props}
      />
    )
  }

  const _values = Array.isArray(value)
    ? value
    : Array.isArray(defaultValue)
      ? defaultValue
      : [min, max]

  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full data-vertical:h-full", className)}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      step={step}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control className="relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative grow overflow-hidden rounded-full bg-muted select-none data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="bg-primary select-none data-horizontal:h-full data-vertical:w-full"
          />
        </SliderPrimitive.Track>
        {Array.from({ length: _values.length }, (_, index) => (
          <SliderPrimitive.Thumb
            data-slot="slider-thumb"
            key={index}
            getAriaValueText={getAriaValueText}
            className="relative block size-3 shrink-0 rounded-full border border-ring bg-white ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 focus-visible:ring-3 focus-visible:outline-hidden active:ring-3 disabled:pointer-events-none disabled:opacity-50"
          />
        ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

// SAFETY: thumbAlignment="edge" keeps the thumb inside the track, so a value's centre runs from half a thumb to the far end minus half a thumb; ticks use the same span to sit under the thumb at each step.
const THUMB_WIDTH = "1.25rem"

function SteppedSlider({
  className,
  min,
  max,
  step,
  getAriaValueText,
  ...props
}: SliderPrimitive.Root.Props & {
  min: number
  max: number
  step: number
} & Pick<SliderPrimitive.Thumb.Props, "getAriaValueText">) {
  const steps = Math.max(1, Math.round((max - min) / step))
  return (
    <SliderPrimitive.Root
      className={cn("w-full", className)}
      data-slot="slider"
      data-size="lg"
      min={min}
      max={max}
      step={step}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control className="relative flex h-9 w-full touch-none items-center select-none data-disabled:opacity-50">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative h-full w-full overflow-hidden rounded-lg bg-muted select-none dark:bg-input/40"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="h-full bg-primary select-none"
          />
          {Array.from({ length: steps + 1 }, (_, index) => (
            <span
              key={index}
              aria-hidden="true"
              data-slot="slider-tick"
              className="pointer-events-none absolute top-1/2 h-2.5 w-px -translate-1/2 rounded-full bg-foreground/25"
              style={{
                left: `calc(${THUMB_WIDTH} / 2 + (100% - ${THUMB_WIDTH}) * ${index / steps})`,
              }}
            />
          ))}
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          getAriaValueText={getAriaValueText}
          style={{ width: THUMB_WIDTH }}
          className="block h-7 shrink-0 rounded-md bg-white shadow-sm ring-ring/50 outline-hidden select-none motion-safe:transition-[box-shadow] hover:ring-3 focus-visible:ring-3 active:ring-3 disabled:pointer-events-none"
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

export { Slider }
