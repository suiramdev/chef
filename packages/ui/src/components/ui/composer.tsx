"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { autoUpdate, flip, offset, shift, size, useFloating } from "@floating-ui/react-dom"
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react"
import { createPortal } from "react-dom"
import { IconAddImage } from "@pixilui/icons/react/add-image"
import { IconAgent } from "@pixilui/icons/react/agent"
import { IconAi } from "@pixilui/icons/react/ai"
import { IconArrowUp } from "@pixilui/icons/react/arrow-up"
import { IconAttach } from "@pixilui/icons/react/attach"
import { IconChat } from "@pixilui/icons/react/chat"
import { IconConnector } from "@pixilui/icons/react/connector"
import { IconClose } from "@pixilui/icons/react/close"
import { IconDisclosure } from "@pixilui/icons/react/disclosure"
import { IconFile } from "@pixilui/icons/react/file"
import { IconFolderOpen } from "@pixilui/icons/react/folder-open"
import { IconFolders } from "@pixilui/icons/react/folders"
import { IconIssue } from "@pixilui/icons/react/issue"
import { IconKnowledge } from "@pixilui/icons/react/knowledge"
import { IconPullRequest } from "@pixilui/icons/react/pull-request"
import { IconReply } from "@pixilui/icons/react/reply"
import { IconStop } from "@pixilui/icons/react/stop"

import { cn } from "../fluid/lib/utils"
import { fontWeights } from "../fluid/lib/font-weight"
import { usePopupShape, useShape } from "../fluid/lib/shape-context"
import { typeClass, useSize } from "../fluid/lib/size-context"
import { spring } from "../fluid/lib/springs"
import { SURFACE_BG, surfaceClasses } from "../fluid/lib/surface-classes"
import { SurfaceProvider, useSurface } from "../fluid/lib/surface-context"
import { ActiveRowHighlight } from "./active-row-highlight"
import { Button } from "./button"
import { motionSafeProps } from "./popup-exit"
import { Separator } from "./separator"
import { Spinner } from "./spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

function Composer({ className, render, children, ...props }: useRender.ComponentProps<"div">) {
  const shape = useShape()
  const level = Math.min(Math.max(2, useSurface() + 1), 8)
  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        className: cn(
          "group/composer relative isolate flex w-full flex-col text-foreground transition-[box-shadow,opacity] duration-80",
          surfaceClasses(level, 2),
          shape.container,
          "has-[[data-slot=composer-input]:focus-visible]:ring-1 has-[[data-slot=composer-input]:focus-visible]:ring-foreground/40",
          "has-[[data-slot=composer-input][aria-disabled=true]]:opacity-60",
          className,
        ),
        children: <SurfaceProvider value={level}>{children}</SurfaceProvider>,
      },
      props,
    ),
    state: { slot: "composer" },
  })
}

function ComposerToasts({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-toasts"
      aria-live="polite"
      className={cn("flex flex-col", className)}
      {...props}
    >
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </div>
  )
}

type ComposerToastProps = {
  icon: React.ReactNode
  title: React.ReactNode
  action?: React.ReactNode
  onDismiss?: () => void
  children?: React.ReactNode
}

function ComposerToast({ icon, title, action, onDismiss, children }: ComposerToastProps) {
  const present = useIsPresent()
  const shape = useShape()
  const level = Math.min(Math.max(2, useSurface() + 1), 8)

  return (
    <motion.div
      data-slot="composer-toast"
      aria-hidden={present ? undefined : true}
      inert={!present}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8, transition: spring.moderate.exit }}
      transition={spring.moderate}
      className="pb-2"
    >
      <div
        className={cn(
          "flex flex-col gap-2 px-3 py-2 text-foreground",
          surfaceClasses(level, 2),
          shape.container,
          typeClass("body", "compact"),
        )}
      >
        <SurfaceProvider value={level}>
          <div className="flex min-h-6 min-w-0 items-center gap-2">
            <span
              data-slot="composer-toast-icon"
              aria-hidden="true"
              className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
            >
              {icon}
            </span>
            <div className="min-w-0 flex-1">{title}</div>
            {action || onDismiss ? (
              <div className="flex shrink-0 items-center gap-1.5">
                {action}
                {onDismiss && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Close toast"
                    onClick={onDismiss}
                  >
                    <IconClose aria-hidden="true" />
                  </Button>
                )}
              </div>
            ) : null}
          </div>
          {children}
        </SurfaceProvider>
      </div>
    </motion.div>
  )
}

function ComposerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer"
      className={cn("flex min-h-11 items-center justify-between gap-2 px-2 pb-2", className)}
      {...props}
    />
  )
}

function ComposerFooterStart({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-footer-start"
      className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-0.5", className)}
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
  /** Fills the control, for something that keeps running until it is pressed again. */
  engaged?: boolean
}

// Keeps a control readable where the voice wave passes behind it.
const OVER_WAVE: Record<number, string> = {
  1: "group-data-voice/composer:not-hover:bg-surface-1",
  2: "group-data-voice/composer:not-hover:bg-surface-2",
  3: "group-data-voice/composer:not-hover:bg-surface-3",
  4: "group-data-voice/composer:not-hover:bg-surface-4",
  5: "group-data-voice/composer:not-hover:bg-surface-5",
  6: "group-data-voice/composer:not-hover:bg-surface-6",
  7: "group-data-voice/composer:not-hover:bg-surface-7",
  8: "group-data-voice/composer:not-hover:bg-surface-8",
}

function ComposerControl({
  className,
  render,
  icon,
  chevron = false,
  engaged = false,
  children,
  ...props
}: ComposerControlProps) {
  const level = useSurface()
  const iconOnly = !chevron && (children === undefined || children === null || children === false)
  return useRender({
    defaultTagName: "button",
    render,
    props: mergeProps<"button">(
      {
        type: "button",
        className: cn(
          "inline-flex h-7 max-w-64 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 whitespace-nowrap outline-none select-none",
          engaged ? "bg-foreground text-background" : "text-muted-foreground",
          typeClass("body", "compact"),
          "transition-[color,background-color,scale] duration-80 ease-out active:scale-[0.97] motion-reduce:active:scale-100",
          !engaged && [
            "hover:bg-hover hover:text-foreground active:bg-active",
            "aria-expanded:bg-active aria-expanded:text-foreground aria-pressed:bg-active aria-pressed:text-foreground aria-pressed:[font-variation-settings:'wght'_550]",
            OVER_WAVE[level],
          ],
          "focus-visible:ring-1 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50",
          "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
          iconOnly && "w-7 justify-center px-0",
          className,
        ),
        children: (
          <>
            {icon ? (
              <span
                data-slot="composer-control-icon"
                aria-hidden="true"
                className={cn(
                  "inline-flex shrink-0 items-center",
                  !engaged && "text-foreground/80",
                )}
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
              <IconDisclosure
                aria-hidden="true"
                data-slot="composer-control-chevron"
                className="-ms-0.5 -me-1 size-4 opacity-60"
              />
            ) : null}
          </>
        ),
      },
      props,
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

type ComposerUsageProps = Omit<React.ComponentProps<"span">, "children" | "role"> & {
  percent: number
  label: string
}

function ComposerUsage({ percent, label, className, ...props }: ComposerUsageProps) {
  const filled = Math.min(Math.max(percent, 0), 100)
  const reduceMotion = useReducedMotion() ?? false

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            data-slot="composer-usage"
            role="meter"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={filled}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-lg px-1 text-caption text-muted-foreground tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-ring",
              className,
            )}
            {...props}
          />
        }
      >
        <svg
          viewBox="0 0 14 14"
          fill="none"
          strokeWidth={2}
          aria-hidden="true"
          className="size-3.5 -rotate-90"
        >
          <circle cx="7" cy="7" r="6" className="stroke-border" />
          {filled > 0 && (
            <motion.circle
              cx="7"
              cy="7"
              r="6"
              strokeLinecap="round"
              initial={false}
              animate={{ pathLength: filled / 100 }}
              transition={reduceMotion ? { duration: 0 } : spring.moderate}
              className="stroke-foreground"
            />
          )}
        </svg>
        {percent}%
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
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
  const glyph = busy ? "busy" : stop ? "stop" : "send"
  return (
    <Button
      variant="primary"
      size="icon-compact"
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
      className={cn("rounded-full disabled:opacity-40", className)}
      {...props}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={glyph}
          aria-hidden="true"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.6, transition: spring.fast.exit }}
          transition={spring.fast}
          className="flex items-center justify-center leading-none"
        >
          {glyph === "busy" ? (
            <Spinner aria-hidden="true" role={undefined} className="size-4" />
          ) : glyph === "stop" ? (
            <IconStop fill="currentColor" aria-hidden="true" className="size-3" />
          ) : (
            <IconArrowUp aria-hidden="true" className="size-4.5" />
          )}
        </motion.span>
      </AnimatePresence>
    </Button>
  )
}

const ComposerChipList = React.createContext(false)

function ComposerContext({
  className,
  children,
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
      >
        <AnimatePresence initial={false}>{children}</AnimatePresence>
      </div>
    </ComposerChipList.Provider>
  )
}

type ComposerChipRemoval =
  | { onRemove: () => void; removeLabel: string }
  | { onRemove?: undefined; removeLabel?: undefined }

type ComposerChipProps = Omit<React.ComponentProps<"span">, "title" | "children"> &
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
  const present = useIsPresent()
  const hasTooltip = title != null || description != null
  const removable = onRemove !== undefined
  const pending = status === "pending"

  const chip = (
    <motion.span
      data-slot="composer-chip"
      data-status={status}
      role={listed && present ? "listitem" : undefined}
      aria-hidden={present ? undefined : true}
      aria-busy={pending || undefined}
      tabIndex={hasTooltip && !removable && present ? 0 : undefined}
      layout="position"
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: pending ? 0.6 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: spring.moderate.exit }}
      transition={spring.moderate}
      className={cn(
        "group/composer-chip inline-flex h-7 max-w-64 min-w-0 shrink-0 items-center gap-1.5 rounded-lg bg-active ps-1.5 pe-2.5 text-body text-foreground outline-none select-none has-data-[slot=composer-chip-remove]:pe-0.5 focus-visible:ring-1 focus-visible:ring-ring",
        "data-[status=error]:bg-destructive-light data-[status=error]:text-destructive data-[status=error]:ring-1 data-[status=error]:ring-destructive/60",
        !present && "pointer-events-none",
        className,
      )}
      {...motionSafeProps(props)}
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
            className="size-5 rounded-[5px] object-cover outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
          />
        ) : (
          icon
        )}
      </span>
      <span data-slot="composer-chip-label" className="min-w-0 truncate">
        {children}
      </span>
      {description != null ? <span className="sr-only">, {description}</span> : null}
      {removable ? (
        <button
          type="button"
          data-slot="composer-chip-remove"
          aria-label={removeLabel}
          onClick={onRemove}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none transition-[color,background-color,scale] duration-80 ease-out hover:bg-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring active:scale-[0.97] active:bg-active motion-reduce:active:scale-100 [&_svg]:pointer-events-none [&_svg]:size-3.5"
        >
          <IconClose aria-hidden="true" />
        </button>
      ) : null}
    </motion.span>
  )

  if (!hasTooltip) return chip

  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent className="max-w-sm flex-col items-start gap-0.5">
        {title != null ? (
          <span style={{ fontVariationSettings: fontWeights.semibold }}>{title}</span>
        ) : null}
        {description != null ? (
          <span className="wrap-anywhere opacity-80">{description}</span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}

type ComposerMentionKind =
  | "project"
  | "repository"
  | "folder"
  | "file"
  | "skill"
  | "connector"
  | "mission"
  | "message"
  | "image"
  | "agent"
  | "issue"
  | "pull-request"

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
  project: <IconFolders aria-hidden="true" />,
  repository: <IconKnowledge aria-hidden="true" />,
  folder: <IconFolderOpen aria-hidden="true" />,
  file: <IconFile aria-hidden="true" />,
  skill: <IconAi aria-hidden="true" />,
  connector: <IconConnector aria-hidden="true" />,
  mission: <IconChat aria-hidden="true" />,
  message: <IconReply aria-hidden="true" />,
  image: <IconAddImage aria-hidden="true" />,
  agent: <IconAgent aria-hidden="true" />,
  issue: <IconIssue aria-hidden="true" />,
  "pull-request": <IconPullRequest aria-hidden="true" />,
}

type ComposerMentionIconRenderer = (mention: ComposerMentionData) => React.ReactNode | undefined

const ComposerMentionIcon = React.createContext<ComposerMentionIconRenderer | null>(null)

type ComposerMentionOpener = (mention: ComposerMentionData) => (() => void) | undefined

const ComposerMentionOpen = React.createContext<ComposerMentionOpener | null>(null)

type ComposerMentionProps = Omit<React.ComponentProps<"span">, "title" | "children"> & {
  mention: ComposerMentionData
  focusable?: boolean
  animateIn?: boolean
}

function ComposerMention({ mention, ...props }: ComposerMentionProps) {
  const renderIcon = React.useContext(ComposerMentionIcon)
  const open = React.useContext(ComposerMentionOpen)?.(mention)

  return (
    <ComposerMentionView
      kind={mention.kind}
      icon={renderIcon?.(mention)}
      prefix={mention.text.startsWith("@") && !mention.label.startsWith("@") ? "@" : undefined}
      label={mention.label}
      title={mention.title}
      description={mention.description}
      onOpen={open}
      {...props}
    />
  )
}

type ComposerMentionViewProps = Omit<ComposerMentionProps, "mention" | "prefix"> & {
  kind: ComposerMentionKind
  icon?: React.ReactNode
  prefix?: string
  label: string
  title?: string
  description?: string
  onOpen?: () => void
}

function ComposerMentionView({
  className,
  kind,
  icon,
  prefix,
  label,
  title,
  description,
  onOpen,
  focusable = true,
  animateIn = false,
  ...props
}: ComposerMentionViewProps) {
  const hasTooltip = title != null || description != null

  const chip = (
    <motion.span
      data-slot="composer-mention"
      data-kind={kind}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen || (focusable && hasTooltip) ? 0 : undefined}
      initial={animateIn ? { opacity: 0, scale: 0.96 } : false}
      animate={{ opacity: 1, scale: 1 }}
      transition={spring.moderate}
      className={cn(
        "inline-flex max-w-full items-baseline gap-1 rounded-md bg-active px-1 py-px align-baseline leading-[1.25] whitespace-nowrap text-foreground ring-1 ring-foreground/10 outline-none ring-inset select-none focus-visible:ring-ring",
        "[&_svg]:pointer-events-none [&_svg]:size-[1.0625em] [&_svg]:shrink-0 [&_svg]:self-center [&_svg:not([class*='text-'])]:text-foreground/70",
        onOpen && "cursor-pointer transition-shadow duration-80 hover:ring-foreground/40",
        className,
      )}
      {...motionSafeProps(
        onOpen
          ? mergeProps<"span">(
              {
                onClick: onOpen,
                onKeyDown: (event) => {
                  if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return
                  event.preventDefault()
                  onOpen()
                },
              },
              props,
            )
          : props,
      )}
    >
      {icon ?? mentionIcons[kind]}
      <span data-slot="composer-mention-label" className="max-w-64 min-w-0 truncate">
        {prefix}
        {label}
        {kind === "skill" ? <span className="text-muted-foreground"> skill</span> : null}
      </span>
      {description != null ? <span className="sr-only">, {description}</span> : null}
    </motion.span>
  )

  if (!hasTooltip) return chip

  return (
    <Tooltip>
      <TooltipTrigger render={chip} />
      <TooltipContent className="max-w-sm flex-col items-start gap-0.5">
        {title != null ? (
          <span style={{ fontVariationSettings: fontWeights.semibold }}>{title}</span>
        ) : null}
        {description != null ? (
          <span className="wrap-anywhere opacity-80">{description}</span>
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
  children,
  ...props
}: ComposerMenuPopoverProps) {
  const shape = usePopupShape()
  const level = Math.min(useSurface() + 2, 8)
  const lastRect = React.useRef<DOMRect | null>(null)
  const { refs, floatingStyles, placement } = useFloating({
    open,
    placement: "top-start",
    strategy: "fixed",
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableWidth, availableHeight, elements }) {
          elements.floating.style.setProperty("--available-width", `${availableWidth}px`)
          elements.floating.style.setProperty("--available-height", `${availableHeight}px`)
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

  const below = placement.startsWith("bottom")

  return createPortal(
    <motion.div
      ref={refs.setFloating}
      data-slot="composer-menu-popover"
      data-side={below ? "bottom" : "top"}
      style={{ ...floatingStyles, ...style }}
      initial={{ scale: 0.96, y: below ? -4 : 4 }}
      animate={{ scale: 1, y: 0 }}
      transition={spring.fast}
      className={cn(
        "z-[var(--z-popover,60)] flex max-h-(--available-height) w-80 max-w-(--available-width) flex-col overflow-hidden text-foreground outline-none",
        below ? "origin-top-left" : "origin-bottom-left",
        surfaceClasses(level, 3),
        shape.container,
        className,
      )}
      {...motionSafeProps(props)}
    >
      <SurfaceProvider value={level}>{children}</SurfaceProvider>
    </motion.div>,
    document.body,
  )
}

function ComposerMenu({ className, children, ref, ...props }: React.ComponentProps<"div">) {
  const shape = usePopupShape()
  const menuRef = React.useRef<HTMLDivElement | null>(null)
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      menuRef.current = node
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    },
    [ref],
  )
  return (
    <div
      ref={setRef}
      data-slot="composer-menu"
      role="listbox"
      className={cn(
        "relative flex max-h-64 min-h-0 flex-col gap-0.5 scroll-py-1 overflow-y-auto overscroll-contain p-1",
        className,
      )}
      {...props}
    >
      <ActiveRowHighlight
        containerRef={menuRef}
        rowSelector="[data-slot=composer-menu-item]"
        activeSelector="[data-slot=composer-menu-item][data-active]"
        className={shape.bg}
      />
      {children}
    </div>
  )
}

type ComposerMenuGroupProps = Omit<React.ComponentProps<"div">, "children"> & {
  label: React.ReactNode
  children: React.ReactNode
}

function ComposerMenuGroup({ className, label, children, ...props }: ComposerMenuGroupProps) {
  const labelId = React.useId()
  return (
    <div
      data-slot="composer-menu-group"
      role="group"
      aria-labelledby={labelId}
      className={cn("flex flex-col gap-0.5 not-first:mt-1", className)}
      {...props}
    >
      <div
        id={labelId}
        role="presentation"
        data-slot="composer-menu-group-label"
        className="flex h-6 shrink-0 items-center px-1.5 text-caption text-muted-foreground"
      >
        {label}
      </div>
      {children}
    </div>
  )
}

function ComposerMenuNote({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="composer-menu-note"
      className={cn(
        "shrink-0 px-2.5 py-1.5 text-caption wrap-anywhere text-muted-foreground not-first:pt-0",
        className,
      )}
      {...props}
    />
  )
}

type ComposerMenuItemProps = Omit<React.ComponentProps<"div">, "id" | "children" | "ref"> & {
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
  const shape = usePopupShape()
  const sizeClasses = useSize("compact")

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
      data-pxi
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
        "group/composer-menu-item relative flex shrink-0 cursor-pointer items-center text-muted-foreground outline-none select-none",
        sizeClasses.control,
        sizeClasses.gap,
        sizeClasses.itemPx,
        sizeClasses.text,
        shape.item,
        "transition-colors duration-80 hover:text-foreground data-active:text-foreground",
        className,
      )}
      {...props}
    >
      {icon ? (
        <span
          data-slot="composer-menu-item-icon"
          aria-hidden="true"
          className="inline-flex shrink-0 text-muted-foreground transition-colors duration-80 group-hover/composer-menu-item:text-foreground group-data-active/composer-menu-item:text-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
        >
          {icon}
        </span>
      ) : null}
      <span data-slot="composer-menu-item-label" className="max-w-2/3 min-w-0 shrink-0 truncate">
        {label}
      </span>
      {description != null ? (
        <span
          data-slot="composer-menu-item-description"
          data-truncate={truncate}
          className="min-w-0 flex-1 truncate text-muted-foreground data-[truncate=start]:text-left data-[truncate=start]:[direction:rtl]"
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
  style,
  children = "Drop files to attach",
  ...props
}: ComposerDropOverlayProps) {
  return (
    <motion.div
      data-slot="composer-drop-overlay"
      data-visible={visible || undefined}
      aria-hidden={!visible}
      initial={false}
      animate={{ opacity: visible ? 1 : 0 }}
      transition={visible ? spring.moderate : spring.moderate.exit}
      style={{ fontVariationSettings: fontWeights.semibold, ...style }}
      className={cn(
        "pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-[inherit] border border-dashed border-fluid-accent bg-surface-2/95 text-body text-foreground",
        className,
      )}
      {...motionSafeProps(props)}
    >
      <IconAttach aria-hidden="true" className="size-4 text-fluid-accent" />
      {children}
    </motion.div>
  )
}

const WAVE_PIXEL = 3
const WAVE_PERIOD = 2600
const WAVE_LANDING = 1100
const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (rank) => (rank + 0.5) / 16,
)

type ComposerWaveState = "idle" | "working" | "landed"

type ComposerWaveProps = Omit<React.ComponentProps<"canvas">, "children"> & {
  state: ComposerWaveState
}

function resolveRgb(color: string): [number, number, number] {
  const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true })
  if (!probe) return [255, 255, 255]
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  const [r = 255, g = 255, b = 255] = probe.getImageData(0, 0, 1, 1).data
  return [r, g, b]
}

function waveFront(elapsed: number, state: ComposerWaveState) {
  if (state === "landed") return elapsed / WAVE_LANDING
  return (elapsed % WAVE_PERIOD) / WAVE_PERIOD
}

function ComposerWave({ className, state, ...props }: ComposerWaveProps) {
  const ref = React.useRef<HTMLCanvasElement>(null)

  React.useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext("2d")
    if (!canvas || !context || state === "idle") return

    const styles = getComputedStyle(canvas)
    const palette = ["--composer-wave-c", "--composer-wave-b", "--composer-wave-a"].map((name) =>
      resolveRgb(styles.getPropertyValue(name).trim()),
    )
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    let cols = 0
    let rows = 0
    let image = context.createImageData(1, 1)

    const resize = () => {
      cols = Math.max(1, Math.ceil(canvas.clientWidth / WAVE_PIXEL))
      rows = Math.max(1, Math.ceil(canvas.clientHeight / WAVE_PIXEL))
      canvas.width = cols
      canvas.height = rows
      image = context.createImageData(cols, rows)
    }

    const draw = (elapsed: number) => {
      const front = waveFront(elapsed, state)
      const fade = state === "landed" ? Math.max(0, 1 - front * 0.6) : 1
      const radius = front * 1.5 - 0.25
      const time = elapsed / 1000
      const data = image.data

      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const u = (x + 0.5) / cols - 0.5
          const v = 1 - (y + 0.5) / rows
          const wobble = Math.sin(x * 0.18 + time * 3) * 0.03 + Math.sin(y * 0.3 - time * 2) * 0.02
          const distance = Math.hypot(u * 1.1, v * 0.9) + wobble
          const offset = (radius - distance) / 0.22
          const edge = Math.min(x, y, cols - 1 - x, rows - 1 - y)
          const aura = still || state === "working" ? Math.max(0, 1 - edge / 4) * 0.55 : 0
          const band = still ? 0 : Math.exp(-offset * offset) * (offset < 0 ? 1 : 0.85)
          const intensity = Math.max(band, aura) * fade
          const index = (y * cols + x) * 4

          if (intensity <= (BAYER_4[(y % 4) * 4 + (x % 4)] ?? 1)) {
            data[index + 3] = 0
            continue
          }

          const tone =
            band >= aura
              ? Math.min(2, Math.max(0, Math.round(1 - offset)))
              : (x + y + Math.floor(time * 6)) % 3
          const [r, g, b] = palette[tone] ?? [255, 255, 255]
          data[index] = r
          data[index + 1] = g
          data[index + 2] = b
          data[index + 3] = Math.round(90 + intensity * 110)
        }
      }

      context.putImageData(image, 0, 0)
    }

    const observer = new ResizeObserver(() => {
      resize()
      if (still && state === "working") draw(0)
    })
    resize()
    observer.observe(canvas)

    if (still) {
      if (state === "working") draw(0)
      return () => {
        observer.disconnect()
        context.clearRect(0, 0, canvas.width, canvas.height)
      }
    }

    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const elapsed = now - start
      if (state === "landed" && elapsed > WAVE_LANDING * 1.25) {
        context.clearRect(0, 0, canvas.width, canvas.height)
        return
      }
      draw(elapsed)
      frame = requestAnimationFrame(tick)
    })

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      context.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [state])

  if (state === "idle") return null

  return (
    <canvas
      ref={ref}
      data-slot="composer-wave"
      data-state={state}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 z-1 size-full rounded-[inherit]",
        className,
      )}
      {...props}
    />
  )
}

const VOICE_ROLL_SECONDS = 0.7
const VOICE_FRAMES_PER_SECOND = 60

type ComposerVoiceSpeaker = "none" | "waiting" | "you" | "agent"

type ComposerVoiceWaveProps = Omit<React.ComponentProps<"canvas">, "children"> & {
  /** `you` rises from the bottom edge, `agent` comes down from the top one, and `waiting` keeps a low line at the bottom. */
  speaker: ComposerVoiceSpeaker
  /** The loudness of the voice now, from 0 to 1, read on every frame. */
  level?: () => number
}

function ComposerVoiceWave({ className, speaker, level, ...props }: ComposerVoiceWaveProps) {
  const ref = React.useRef<HTMLCanvasElement>(null)
  const current = React.useRef({ speaker, level })
  const wake = React.useRef<() => void>(() => {})

  React.useLayoutEffect(() => {
    current.current = { speaker, level }
    wake.current()
  }, [speaker, level])

  React.useEffect(() => {
    const canvas = ref.current
    const context = canvas?.getContext("2d")
    if (!canvas || !context) return

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches
    const heard: number[] = Array.from(
      { length: Math.ceil(VOICE_ROLL_SECONDS * VOICE_FRAMES_PER_SECOND) + 1 },
      () => 0,
    )
    let palette: Array<[number, number, number]> = []
    let cols = 0
    let rows = 0
    let image = context.createImageData(1, 1)
    let hold = 0
    let fromTop = false
    let frame = 0

    const resize = () => {
      cols = Math.max(1, Math.ceil(canvas.clientWidth / WAVE_PIXEL))
      rows = Math.max(1, Math.ceil(canvas.clientHeight / WAVE_PIXEL))
      canvas.width = cols
      canvas.height = rows
      image = context.createImageData(cols, rows)
    }

    const readPalette = () => {
      const styles = getComputedStyle(canvas)
      palette = ["--composer-wave-a", "--composer-wave-b", "--composer-wave-c"].map((name) =>
        resolveRgb(styles.getPropertyValue(name).trim()),
      )
    }

    const draw = (time: number) => {
      const data = image.data

      for (let x = 0; x < cols; x++) {
        const side = Math.abs((x + 0.5) / cols - 0.5) * 2
        const loudness = heard[Math.round(side * (heard.length - 1))] ?? 0
        const swell =
          0.5 + 0.28 * Math.sin(x * 0.075 - time * 1.7) + 0.22 * Math.sin(x * 0.031 + time * 1.1)
        const height =
          hold * (0.07 + loudness * (1 - side * side * 0.55) * (0.24 + 0.36 * swell))

        for (let y = 0; y < rows; y++) {
          const distance = (fromTop ? y + 0.5 : rows - y - 0.5) / rows / Math.max(height, 0.001)
          const index = (y * cols + x) * 4
          const threshold = BAYER_4[(y % 4) * 4 + (x % 4)] ?? 1
          const intensity = distance > 1.25 ? 0 : Math.min(1, (1.25 - distance) * 0.95)

          if (intensity <= threshold) {
            data[index + 3] = 0
            continue
          }

          const crest = distance > 0.55 && distance < 1.1 && threshold < 0.2
          const [r, g, b] = palette[crest ? 1 : fromTop ? 2 : 0] ?? [255, 255, 255]
          data[index] = r
          data[index + 1] = g
          data[index + 2] = b
          data[index + 3] = Math.round((90 + intensity * 110) * Math.min(1, hold * 1.6))
        }
      }

      context.putImageData(image, 0, 0)
    }

    const step = (now: number) => {
      const { speaker: who, level: read } = current.current
      const goal = who === "none" ? 0 : who === "waiting" ? 0.3 : 1

      if (who !== "none") {
        if (fromTop !== (who === "agent")) heard.fill(0)
        fromTop = who === "agent"
      }

      if (still) {
        hold = goal
        heard.fill(who === "waiting" ? 0.12 : 0.4)
        frame = 0
        draw(0)
        return
      }

      hold += (goal - hold) * 0.12
      heard.pop()
      heard.unshift(
        who === "you" || who === "agent" ? Math.min(1, Math.max(0, read?.() ?? 0)) : 0.12,
      )

      if (goal === 0 && hold < 0.01) {
        hold = 0
        frame = 0
        context.clearRect(0, 0, cols, rows)
        return
      }

      draw(now / 1000)
      frame = requestAnimationFrame(step)
    }

    wake.current = () => {
      if (frame !== 0 || (current.current.speaker === "none" && hold === 0)) return
      readPalette()
      frame = requestAnimationFrame(step)
    }

    const observer = new ResizeObserver(() => {
      resize()
      wake.current()
    })
    resize()
    observer.observe(canvas)
    wake.current()

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      wake.current = () => {}
    }
  }, [])

  return (
    <canvas
      ref={ref}
      data-slot="composer-voice-wave"
      data-speaker={speaker}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 -z-1 size-full rounded-[inherit]",
        className,
      )}
      {...props}
    />
  )
}

type ComposerVoiceTextProps = React.ComponentProps<"div"> & {
  muted?: boolean
}

function ComposerVoiceText({ className, muted = false, ...props }: ComposerVoiceTextProps) {
  return (
    <div
      data-slot="composer-voice-text"
      className={cn(
        "max-h-72 min-h-12 overflow-y-auto px-4 pt-3.5 pb-1.5 text-base leading-relaxed text-pretty wrap-break-word md:text-sm",
        muted ? "text-muted-foreground" : "text-card-foreground",
        className,
      )}
      {...props}
    />
  )
}

function ComposerVoiceStatus({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="composer-voice-status"
      role="status"
      className={cn(
        "inline-flex h-7 max-w-64 items-center truncate rounded-lg px-2 text-foreground empty:hidden",
        typeClass("body", "compact"),
        SURFACE_BG[useSurface()],
        className,
      )}
      {...props}
    />
  )
}

function ComposerVoiceEnd({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <Button
      variant="primary"
      size="compact"
      data-slot="composer-voice-end"
      className={cn("rounded-full", className)}
      {...props}
    />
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
  ComposerMentionIcon,
  ComposerMentionOpen,
  ComposerMentionView,
  ComposerMenu,
  ComposerMenuGroup,
  ComposerMenuItem,
  ComposerMenuNote,
  ComposerMenuPopover,
  ComposerSubmit,
  ComposerToast,
  ComposerToasts,
  ComposerUsage,
  ComposerVoiceEnd,
  ComposerVoiceStatus,
  ComposerVoiceText,
  ComposerVoiceWave,
  ComposerWave,
}
export type {
  ComposerVoiceSpeaker,
  ComposerVoiceTextProps,
  ComposerVoiceWaveProps,
  ComposerWaveProps,
  ComposerChipProps,
  ComposerControlProps,
  ComposerDropOverlayProps,
  ComposerMentionData,
  ComposerMentionIconRenderer,
  ComposerMentionKind,
  ComposerMentionOpener,
  ComposerMentionProps,
  ComposerMentionViewProps,
  ComposerMenuGroupProps,
  ComposerMenuItemProps,
  ComposerMenuPopoverProps,
  ComposerSubmitProps,
  ComposerToastProps,
  ComposerUsageProps,
}
