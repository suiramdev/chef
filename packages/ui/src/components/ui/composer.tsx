"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
} from "@floating-ui/react-dom"
import { createPortal } from "react-dom"
import { IconAgent } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconAgent"
import { IconArrowShareLeft } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowShareLeft"
import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp"
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall"
import { IconCrossMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCrossMedium"
import { IconFileText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFileText"
import { IconBubbleText } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBubbleText"
import { IconImages1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconImages1"
import { IconFolder1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolder1"
import { IconFolderOpen } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconFolderOpen"
import { IconPaperclip2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPaperclip2"
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo"
import { IconStop } from "@central-icons-react/round-filled-radius-3-stroke-2/IconStop"
import { cn } from "cn"

import { Separator } from "./separator"
import { Spinner } from "./spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

function Composer({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        className: cn(
          "group/composer relative flex w-full flex-col rounded-3xl border border-border/80 bg-card/90 text-card-foreground shadow-lg shadow-black/5 backdrop-blur-md backdrop-saturate-150 motion-safe:transition-[border-color,box-shadow] dark:border-border dark:bg-input/20 dark:shadow-black/30",
          "has-[[data-slot=composer-input]:focus-visible]:border-ring/70 has-[[data-slot=composer-input]:focus-visible]:ring-3 has-[[data-slot=composer-input]:focus-visible]:ring-ring/15",
          "has-[[data-slot=composer-input][aria-disabled=true]]:opacity-70",
          className
        ),
      },
      props
    ),
    state: { slot: "composer" },
  })
}

function ComposerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer"
      className={cn(
        "flex min-h-12 items-center justify-between gap-2 px-2.5 pb-2.5",
        className
      )}
      {...props}
    />
  )
}

function ComposerFooterStart({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer-start"
      className={cn(
        "flex min-w-0 flex-1 flex-wrap items-center gap-0.5",
        className
      )}
      {...props}
    />
  )
}

function ComposerFooterEnd({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer-end"
      className={cn("flex shrink-0 items-center gap-1.5", className)}
      {...props}
    />
  )
}

type ComposerControlProps = useRender.ComponentProps<"button"> & {
  icon?: React.ReactNode
  chevron?: boolean
}

function ComposerControl({
  className,
  render,
  icon,
  chevron = false,
  children,
  ...props
}: ComposerControlProps) {
  const iconOnly = children === undefined || children === null || children === false
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        type: "button",
        className: cn(
          "inline-flex h-7 max-w-64 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-transparent px-2 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none select-none motion-safe:transition-[color,background-color,scale] motion-safe:duration-150 motion-safe:ease-out hover:bg-muted active:scale-[0.97] motion-reduce:active:scale-100 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 dark:hover:bg-muted/60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
          iconOnly && "w-7 justify-center px-0",
          className
        ),
        children: (
          <>
            {icon ? (
              <span
                data-slot="composer-control-icon"
                aria-hidden="true"
                className="inline-flex shrink-0 items-center text-card-foreground/80"
              >
                {icon}
              </span>
            ) : null}
            {iconOnly ? null : (
              <span data-slot="composer-control-label" className="truncate">
                {children}
              </span>
            )}
            {chevron ? (
              <IconChevronDownSmall
                aria-hidden="true"
                data-slot="composer-control-chevron"
                className="-ms-0.5 -me-1 size-4 opacity-60"
              />
            ) : null}
          </>
        ),
      },
      props
    ),
    state: { slot: "composer-control" },
  })
}

function ComposerControlSeparator({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Separator>, "orientation">) {
  return (
    <Separator
      orientation="vertical"
      data-slot="composer-control-separator"
      className={cn("mx-1 h-4 data-vertical:self-center", className)}
      {...props}
    />
  )
}

type ComposerSubmitProps = Omit<
  React.ComponentProps<"button">,
  "type" | "children" | "aria-label"
> & {
  mode?: "send" | "stop"
  label: string
  busy?: boolean
  onStop?: () => void
}

function ComposerSubmit({
  className,
  mode = "send",
  label,
  busy = false,
  disabled = false,
  onStop,
  onClick,
  ...props
}: ComposerSubmitProps) {
  const stop = mode === "stop"
  return (
    <button
      data-slot="composer-submit"
      data-mode={mode}
      type={stop ? "button" : "submit"}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled}
      onClick={(event) => {
        onClick?.(event)
        if (stop && !event.defaultPrevented) onStop?.()
      }}
      className={cn(
        "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm outline-none motion-safe:transition-[background-color,opacity,transform] hover:bg-primary/85 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:pointer-events-none disabled:opacity-40 data-[mode=stop]:bg-foreground data-[mode=stop]:text-background data-[mode=stop]:hover:bg-foreground/85 motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    >
      {busy ? (
        <Spinner aria-hidden="true" role={undefined} className="size-4" />
      ) : stop ? (
        <IconStop aria-hidden="true" className="size-3.5" />
      ) : (
        <IconArrowUp aria-hidden="true" className="size-4.5" />
      )}
    </button>
  )
}

const ComposerChipList = React.createContext(false)

function ComposerContext({
  className,
  "aria-label": ariaLabel = "Context",
  ...props
}: React.ComponentProps<"div">) {
  return (
    <ComposerChipList.Provider value={true}>
      <div
        data-slot="composer-context"
        role="list"
        aria-label={ariaLabel}
        className={cn("flex flex-wrap gap-1.5 px-3 pt-3 empty:hidden", className)}
        {...props}
      />
    </ComposerChipList.Provider>
  )
}

type ComposerChipRemoval =
  | { onRemove: () => void; removeLabel: string }
  | { onRemove?: undefined; removeLabel?: undefined }

type ComposerChipProps = Omit<
  React.ComponentProps<"span">,
  "title" | "children"
> &
  ComposerChipRemoval & {
    icon?: React.ReactNode
    thumbnail?: string
    status?: "pending" | "error"
    title?: React.ReactNode
    description?: React.ReactNode
    children: React.ReactNode
  }

function ComposerChip({
  className,
  icon,
  thumbnail,
  status,
  title,
  description,
  onRemove,
  removeLabel,
  children,
  ...props
}: ComposerChipProps) {
  const listed = React.useContext(ComposerChipList)
  const hasTooltip = title != null || description != null
  const removable = onRemove !== undefined
  const pending = status === "pending"

  const chip = (
    <span
      data-slot="composer-chip"
      data-status={status}
      role={listed ? "listitem" : undefined}
      aria-busy={pending || undefined}
      tabIndex={hasTooltip && !removable ? 0 : undefined}
      className={cn(
        "group/composer-chip inline-flex h-7 max-w-64 min-w-0 shrink-0 items-center gap-1.5 rounded-lg bg-muted ps-1.5 pe-2.5 text-sm text-foreground outline-none select-none has-data-[slot=composer-chip-remove]:pe-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 data-[status=error]:bg-destructive/10 data-[status=error]:text-destructive data-[status=error]:ring-1 data-[status=error]:ring-destructive/60 data-[status=pending]:opacity-60 dark:bg-muted/70",
        "transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 motion-safe:starting:scale-96 motion-reduce:transition-opacity",
        className
      )}
      {...props}
    >
      <span
        data-slot="composer-chip-media"
        aria-hidden="true"
        className="inline-flex size-5 shrink-0 items-center justify-center text-muted-foreground group-data-[status=error]/composer-chip:text-destructive [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
      >
        {pending ? (
          <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
        ) : thumbnail ? (
          <img
            src={thumbnail}
            alt=""
            draggable={false}
            className="size-5 rounded-[5px] object-cover"
          />
        ) : (
          icon
        )}
      </span>
      <span data-slot="composer-chip-label" className="min-w-0 truncate">
        {children}
      </span>
      {description != null ? (
        <span className="sr-only">, {description}</span>
      ) : null}
      {removable ? (
        <button
          type="button"
          data-slot="composer-chip-remove"
          aria-label={removeLabel}
          onClick={onRemove}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-[0.97] motion-safe:transition-[color,background-color,scale] motion-safe:duration-150 motion-safe:ease-out motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-3.5"
        >
          <IconCrossMedium aria-hidden="true" />
        </button>
      ) : null}
    </span>
  )

  if (!hasTooltip) return chip

  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent className="max-w-sm flex-col items-start gap-0.5">
        {title != null ? <span className="font-medium">{title}</span> : null}
        {description != null ? (
          <span className="wrap-anywhere opacity-80">{description}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}

type ComposerMentionKind =
  | "repository"
  | "folder"
  | "file"
  | "skill"
  | "mission"
  | "message"
  | "image"
  | "agent"

type ComposerMentionData = {
  key: string
  kind: ComposerMentionKind
  text: string
  label: string
  title?: string
  description?: string
  payload: unknown
}

const mentionIcons: Record<ComposerMentionKind, React.ReactNode> = {
  repository: <IconFolder1 aria-hidden="true" />,
  folder: <IconFolderOpen aria-hidden="true" />,
  file: <IconFileText aria-hidden="true" />,
  skill: <IconSparklesTwo aria-hidden="true" />,
  mission: <IconBubbleText aria-hidden="true" />,
  message: <IconArrowShareLeft aria-hidden="true" />,
  image: <IconImages1 aria-hidden="true" />,
  agent: <IconAgent aria-hidden="true" />,
}

type ComposerMentionProps = Omit<
  React.ComponentProps<"span">,
  "title" | "children"
> & {
  mention: ComposerMentionData
  focusable?: boolean
  /** "chip" inside the editor; "link" inside sent messages, read as inline text. */
  variant?: "chip" | "link"
}

function ComposerMention({
  className,
  mention,
  focusable = true,
  variant = "chip",
  ...props
}: ComposerMentionProps) {
  const hasTooltip = mention.title != null || mention.description != null

  const chip = (
    <span
      data-slot="composer-mention"
      data-kind={mention.kind}
      data-variant={variant}
      tabIndex={focusable && hasTooltip ? 0 : undefined}
      className={cn(
        variant === "link"
          ? "inline-flex max-w-full items-baseline gap-0.5 rounded-sm align-baseline font-medium whitespace-nowrap text-primary underline decoration-primary/40 underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 dark:text-primary-foreground [&_svg]:pointer-events-none [&_svg]:size-[1em] [&_svg]:shrink-0 [&_svg]:self-center"
          : "inline-flex max-w-full items-baseline gap-1 rounded-md bg-primary/10 px-1 py-px align-baseline leading-[1.25] whitespace-nowrap text-foreground ring-1 ring-primary/25 outline-none ring-inset select-none focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-primary/25 dark:ring-primary/60",
        "[&_svg]:pointer-events-none [&_svg]:size-[1.0625em] [&_svg]:shrink-0 [&_svg]:self-center [&_svg]:text-primary dark:[&_svg]:text-foreground",
        className
      )}
      {...props}
    >
      {mentionIcons[mention.kind]}
      <span
        data-slot="composer-mention-label"
        className="max-w-64 min-w-0 truncate"
      >
        {mention.text.startsWith("@") && !mention.label.startsWith("@") ? "@" : null}
        {mention.label}
        {mention.kind === "skill" ? (
          <span className="text-muted-foreground"> skill</span>
        ) : null}
      </span>
      {mention.description != null ? (
        <span className="sr-only">, {mention.description}</span>
      ) : null}
    </span>
  )

  if (!hasTooltip) return chip

  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent className="max-w-sm flex-col items-start gap-0.5">
        {mention.title != null ? (
          <span className="font-medium">{mention.title}</span>
        ) : null}
        {mention.description != null ? (
          <span className="wrap-anywhere opacity-80">
            {mention.description}
          </span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}

type ComposerMenuPopoverProps = React.ComponentProps<"div"> & {
  open: boolean
  getAnchorRect: () => DOMRect | null
}

function ComposerMenuPopover({
  className,
  style,
  open,
  getAnchorRect,
  ...props
}: ComposerMenuPopoverProps) {
  const lastRect = React.useRef<DOMRect | null>(null)
  const { refs, floatingStyles } = useFloating({
    open,
    placement: "top-start",
    strategy: "fixed",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableWidth, availableHeight, elements }) {
          elements.floating.style.setProperty(
            "--available-width",
            `${availableWidth}px`
          )
          elements.floating.style.setProperty(
            "--available-height",
            `${availableHeight}px`
          )
        },
      }),
    ],
  })

  React.useLayoutEffect(() => {
    refs.setReference({
      getBoundingClientRect() {
        const rect = getAnchorRect()
        if (rect !== null) lastRect.current = rect
        return lastRect.current ?? new DOMRect()
      },
    })
  }, [refs, getAnchorRect])

  if (!open) return null

  return createPortal(
    <div
      ref={refs.setFloating}
      data-slot="composer-menu-popover"
      style={{ ...floatingStyles, ...style }}
      className={cn(
        "z-50 flex max-h-(--available-height) w-80 max-w-(--available-width) flex-col overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none",
        className
      )}
      {...props}
    />,
    document.body
  )
}

function ComposerMenu({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-menu"
      role="listbox"
      className={cn(
        "max-h-64 min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1",
        className
      )}
      {...props}
    />
  )
}

type ComposerMenuGroupProps = Omit<React.ComponentProps<"div">, "children"> & {
  label: React.ReactNode
  children: React.ReactNode
}

function ComposerMenuGroup({
  className,
  label,
  children,
  ...props
}: ComposerMenuGroupProps) {
  const labelId = React.useId()
  return (
    <div
      data-slot="composer-menu-group"
      role="group"
      aria-labelledby={labelId}
      className={cn("not-first:mt-1", className)}
      {...props}
    >
      <div
        id={labelId}
        role="presentation"
        data-slot="composer-menu-group-label"
        className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground"
      >
        {label}
      </div>
      {children}
    </div>
  )
}

type ComposerMenuItemProps = Omit<
  React.ComponentProps<"div">,
  "id" | "children" | "ref"
> & {
  id: string
  active?: boolean
  icon?: React.ReactNode
  label: React.ReactNode
  description?: React.ReactNode
  truncate?: "start" | "end"
}

function ComposerMenuItem({
  className,
  id,
  active = false,
  icon,
  label,
  description,
  truncate = "end",
  onPointerDown,
  onMouseDown,
  ...props
}: ComposerMenuItemProps) {
  const ref = React.useRef<HTMLDivElement>(null)

  React.useLayoutEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" })
  }, [active])

  return (
    <div
      ref={ref}
      id={id}
      role="option"
      aria-selected={active}
      data-slot="composer-menu-item"
      data-active={active || undefined}
      onPointerDown={(event) => {
        onPointerDown?.(event)
        event.preventDefault()
      }}
      onMouseDown={(event) => {
        onMouseDown?.(event)
        event.preventDefault()
      }}
      className={cn(
        "flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm outline-none select-none hover:bg-accent/60 data-active:bg-accent data-active:text-accent-foreground",
        className
      )}
      {...props}
    >
      {icon ? (
        <span
          data-slot="composer-menu-item-icon"
          aria-hidden="true"
          className="inline-flex shrink-0 text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
        >
          {icon}
        </span>
      ) : null}
      <span
        data-slot="composer-menu-item-label"
        className="max-w-2/3 min-w-0 shrink-0 truncate"
      >
        {label}
      </span>
      {description != null ? (
        <span
          data-slot="composer-menu-item-description"
          data-truncate={truncate}
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground data-[truncate=start]:text-left data-[truncate=start]:[direction:rtl]"
        >
          <bdi>{description}</bdi>
        </span>
      ) : null}
    </div>
  )
}

type ComposerDropOverlayProps = React.ComponentProps<"div"> & {
  visible: boolean
}

function ComposerDropOverlay({
  className,
  visible,
  children = "Drop files to attach",
  ...props
}: ComposerDropOverlayProps) {
  return (
    <div
      data-slot="composer-drop-overlay"
      data-visible={visible || undefined}
      aria-hidden={!visible}
      className={cn(
        "pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-[inherit] border-2 border-dashed border-primary/60 bg-card/95 text-sm font-medium text-foreground opacity-0 transition-opacity duration-150 ease-out data-visible:opacity-100 dark:bg-background/95",
        className
      )}
      {...props}
    >
      <IconPaperclip2 aria-hidden="true" className="size-4 text-primary" />
      {children}
    </div>
  )
}

// Spread with golden-ratio steps so the field looks random but renders the same every time.
const composerSparkles = Array.from({ length: 18 }, (_, index) => {
  const tones = ["a", "b", "c"] as const

  return {
    x: `${((index * 0.618034 + 0.08) % 1) * 100}%`,
    y: `${(((index * 0.414214 + 0.21) % 1) * 0.8 + 0.12) * 100}%`,
    size: index % 3 === 0 ? 3 : 6 + ((index * 5) % 5),
    shape: index % 3 === 0 ? "dot" : "star",
    tone: `var(--composer-glow-${tones[index % 3]})`,
    delay: `${((index * 0.29) % 1.6).toFixed(2)}s`,
    duration: `${(2.2 + ((index * 0.53) % 1.4)).toFixed(2)}s`,
  }
})

type ComposerSparklesProps = Omit<React.ComponentProps<"div">, "children"> & {
  state: "idle" | "active" | "done"
}

/** Decorative particles for AI work on the prompt: drifting while `active`, one burst on `done`. */
function ComposerSparkles({ className, state, ...props }: ComposerSparklesProps) {
  if (state === "idle") return null

  return (
    <div
      data-slot="composer-sparkles"
      data-state={state}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 z-1 overflow-hidden rounded-[inherit]",
        className
      )}
      {...props}
    >
      {state === "done" ? <span data-slot="composer-sparkles-sheen" /> : null}
      {composerSparkles.map((sparkle, index) => (
        <span
          key={index}
          data-slot="composer-sparkle"
          data-shape={sparkle.shape}
          style={
            {
              "--x": sparkle.x,
              "--y": sparkle.y,
              "--size": `${sparkle.size}px`,
              "--tone": sparkle.tone,
              "--delay": sparkle.delay,
              "--duration": sparkle.duration,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  )
}

export {
  Composer,
  ComposerChip,
  ComposerContext,
  ComposerControl,
  ComposerControlSeparator,
  ComposerDropOverlay,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerMention,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerMenuPopover,
  ComposerSparkles,
  ComposerSubmit,
}
export type {
  ComposerSparklesProps,
  ComposerChipProps,
  ComposerControlProps,
  ComposerDropOverlayProps,
  ComposerMentionData,
  ComposerMentionKind,
  ComposerMentionProps,
  ComposerMenuGroupProps,
  ComposerMenuItemProps,
  ComposerMenuPopoverProps,
  ComposerSubmitProps,
}
