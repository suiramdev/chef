import { Select as SelectPrimitive } from "@base-ui/react/select"
import { cn } from "cn"

/**
 * Select trigger that reads as part of a sentence: it inherits the surrounding
 * font and shows its value in the primary color with a dashed underline, the
 * cue that the word is selectable. Compose with `Select`, `SelectValue`,
 * `SelectContent` and `SelectItem` from `./select`.
 */
function InlineSelectTrigger({
  className,
  ...props
}: SelectPrimitive.Trigger.Props) {
  return (
    <SelectPrimitive.Trigger
      data-slot="inline-select-trigger"
      className={cn(
        "-mx-1 inline-flex max-w-full rounded-[0.35em] px-1 align-baseline font-[inherit] underline decoration-dashed decoration-[0.06em] underline-offset-[0.18em] outline-none select-none",
        "[--inline-select:var(--primary)] dark:[--inline-select:color-mix(in_oklab,var(--primary),var(--foreground)_40%)]",
        "text-(color:--inline-select) decoration-(color:--inline-select)/55",
        "transition-[background-color,text-decoration-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-colors",
        "hover:bg-(--inline-select)/10 hover:decoration-(color:--inline-select) active:scale-[0.98] data-popup-open:bg-(--inline-select)/10 data-popup-open:decoration-(color:--inline-select)",
        "focus-visible:ring-3 focus-visible:ring-ring/50",
        "disabled:cursor-not-allowed disabled:opacity-50 data-placeholder:text-muted-foreground data-placeholder:decoration-muted-foreground/50",
        "aria-invalid:ring-3 aria-invalid:ring-destructive/20",
        "*:data-[slot=select-value]:truncate",
        className
      )}
      {...props}
    />
  )
}

export { InlineSelectTrigger }
