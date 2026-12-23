"use client"

import * as React from "react"
import { IconAdd } from "@pixilui/icons/react/add"
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right"
import { IconCheck } from "@pixilui/icons/react/check"
import { IconReorder } from "@pixilui/icons/react/reorder"
import { IconSearch } from "@pixilui/icons/react/search"
import { IconSettings } from "@pixilui/icons/react/settings"
import { Reorder, useDragControls } from "motion/react"

import { fontWeights } from "../fluid/lib/font-weight"
import { usePopupShape } from "../fluid/lib/shape-context"
import { formatShortcut, matchesShortcut, parseShortcut, useIsMac } from "../fluid/lib/shortcut"
import { spring } from "../fluid/lib/springs"
import { SURFACE_BG } from "../fluid/lib/surface-classes"
import { useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"

import { ActiveRowHighlight } from "./active-row-highlight"
import { Button } from "./button"
import { ComposerControl, type ComposerControlProps } from "./composer"
import { KbdGroup } from "./kbd"
import { scoreModelPickerSearch } from "./model-picker-search"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Spinner } from "./spinner"

export interface ModelPickerProvider {
  id: string
  name: string
  icon?: React.ReactNode
  status?: string
  disabled?: boolean
  defaultModel?: { name?: string; detail?: string }
  defaultOption?: boolean
}

export interface ModelPickerModel {
  id: string
  providerId: string
  name: string
  description?: string
  detail?: string
  favorite: boolean
  disabledReason?: string
}

export interface ModelPickerValue {
  providerId: string
  modelId: string | null
}

export type ModelPickerTriggerProps = Omit<
  ComposerControlProps,
  "render" | "children" | "icon" | "chevron" | "disabled"
>

export interface ModelPickerProps {
  providers: ReadonlyArray<ModelPickerProvider>
  models: ReadonlyArray<ModelPickerModel>
  value: ModelPickerValue | null
  onValueChange(value: ModelPickerValue): void
  onFavoritesReorder?(favorites: ReadonlyArray<ModelPickerModel>): Promise<void>
  lockedProviderIds?: ReadonlyArray<string> | null
  loadingProviderIds?: ReadonlyArray<string>
  defaultModelLabel?: string
  placeholder?: string
  disabled?: boolean
  open?: boolean
  onOpenChange?(open: boolean): void
  triggerProps?: ModelPickerTriggerProps
  triggerDetail?: string
  options?: React.ReactNode
  onAddModels?(): void
  onEdit?(): void
  onCycleEffort?(): void
}

const LOCKED_REASON = "Locked to this mission"
const CYCLE_EFFORT = "mod+shift+/"

interface Row {
  key: string
  providerId: string
  modelId: string | null
  label: string
  detail?: string
  providerName: string
  icon?: React.ReactNode
  model?: ModelPickerModel
  disabledReason?: string
}

function rowKey(providerId: string, modelId: string | null) {
  return JSON.stringify([providerId, modelId])
}

function ModelPicker({
  providers,
  models,
  value,
  onValueChange,
  onFavoritesReorder,
  lockedProviderIds = null,
  loadingProviderIds = [],
  defaultModelLabel = "Default",
  placeholder = "Select model",
  disabled = false,
  open: openProp,
  onOpenChange,
  triggerProps,
  triggerDetail,
  options,
  onAddModels,
  onEdit,
  onCycleEffort,
}: ModelPickerProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(false)
  const detailId = React.useId()
  const open = openProp ?? uncontrolledOpen
  const searchRef = React.useRef<HTMLInputElement>(null)
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setUncontrolledOpen(next)
      onOpenChange?.(next)
    },
    [openProp, onOpenChange],
  )

  const provider = value ? providers.find((entry) => entry.id === value.providerId) : undefined
  const model =
    value && value.modelId !== null
      ? models.find((entry) => entry.providerId === value.providerId && entry.id === value.modelId)
      : undefined
  const modelLabel = !value
    ? placeholder
    : value.modelId === null
      ? provider?.defaultModel?.name
        ? `${defaultModelLabel} (${provider.defaultModel.name})`
        : defaultModelLabel
      : (model?.name ?? value.modelId)
  const accessibleName = value
    ? `Model: ${provider ? `${provider.name}, ` : ""}${modelLabel}`
    : placeholder

  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <ComposerControl
        aria-label={accessibleName}
        {...triggerProps}
        aria-describedby={
          [triggerProps?.["aria-describedby"], triggerDetail ? detailId : undefined]
            .filter(Boolean)
            .join(" ") || undefined
        }
        render={<PopoverTrigger />}
        disabled={disabled}
        icon={provider?.icon}
        chevron
        data-slot="model-picker-trigger"
      >
        {modelLabel}
        {triggerDetail ? (
          <span className="font-normal text-muted-foreground">
            <span aria-hidden="true"> · </span>
            <span id={detailId}>{triggerDetail}</span>
          </span>
        ) : null}
      </ComposerControl>
      <PopoverContent
        aria-label="Choose model"
        side="top"
        align="start"
        sideOffset={8}
        className="max-h-(--available-height) w-88 max-w-[calc(100vw-1rem)] gap-0 overflow-hidden p-1"
        initialFocus={searchRef}
      >
        <ModelPickerPanel
          providers={providers}
          models={models}
          value={value}
          lockedProviderIds={lockedProviderIds}
          loadingProviderIds={loadingProviderIds}
          defaultModelLabel={defaultModelLabel}
          searchRef={searchRef}
          options={options}
          onFavoritesReorder={onFavoritesReorder}
          onAddModels={
            onAddModels &&
            (() => {
              setOpen(false)
              onAddModels()
            })
          }
          onEdit={
            onEdit &&
            (() => {
              setOpen(false)
              onEdit()
            })
          }
          onCycleEffort={onCycleEffort}
          onSelect={(next) => {
            onValueChange(next)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

interface PanelProps extends Pick<
  ModelPickerProps,
  "options" | "onFavoritesReorder" | "onAddModels" | "onEdit" | "onCycleEffort"
> {
  providers: ReadonlyArray<ModelPickerProvider>
  models: ReadonlyArray<ModelPickerModel>
  value: ModelPickerValue | null
  lockedProviderIds: ReadonlyArray<string> | null
  loadingProviderIds: ReadonlyArray<string>
  defaultModelLabel: string
  searchRef: React.RefObject<HTMLInputElement | null>
  onSelect(value: ModelPickerValue): void
}

function ModelPickerPanel({
  providers,
  models,
  value,
  lockedProviderIds,
  loadingProviderIds,
  defaultModelLabel,
  searchRef,
  options,
  onFavoritesReorder,
  onAddModels,
  onEdit,
  onCycleEffort,
  onSelect,
}: PanelProps) {
  const baseId = React.useId()
  const shape = usePopupShape()
  const surface = Math.min(useSurface() + 1, 8)
  const mac = useIsMac()
  const listRef = React.useRef<HTMLDivElement>(null)
  const actionsRef = React.useRef<HTMLDivElement>(null)
  const listboxId = `${baseId}-listbox`
  const reorderHintId = `${baseId}-reorder-hint`
  const [query, setQuery] = React.useState("")
  const [chosenKey, setActiveKey] = React.useState<string | null>(null)
  const [draftOrder, setDraftOrder] = React.useState<ReadonlyArray<string> | null>(null)
  const [announcement, setAnnouncement] = React.useState("")

  const searching = query.trim().length > 0
  const selectedKey = value ? rowKey(value.providerId, value.modelId) : null
  const providerById = new Map(providers.map((entry) => [entry.id, entry]))
  const known = models.filter((entry) => providerById.has(entry.providerId))

  const providerDisabledReason = (entry: ModelPickerProvider) => {
    if (lockedProviderIds !== null && !lockedProviderIds.includes(entry.id)) return LOCKED_REASON
    return entry.disabled ? (entry.status ?? "Unavailable") : undefined
  }

  const toRow = (entry: ModelPickerModel): Row => {
    const provider = providerById.get(entry.providerId)
    return {
      key: rowKey(entry.providerId, entry.id),
      providerId: entry.providerId,
      modelId: entry.id,
      label: entry.name,
      detail: entry.detail,
      providerName: provider?.name ?? "",
      icon: provider?.icon,
      model: entry,
      disabledReason: (provider && providerDisabledReason(provider)) ?? entry.disabledReason,
    }
  }

  const favorites = known.filter((entry) => entry.favorite).map(toRow)
  const orderedFavorites = draftOrder
    ? [...favorites].sort((a, b) => draftOrder.indexOf(a.key) - draftOrder.indexOf(b.key))
    : favorites

  const defaults = providers
    .filter((entry) => entry.defaultOption !== false && !(lockedProviderIds && providerDisabledReason(entry)))
    .map(
      (entry): Row => ({
        key: rowKey(entry.id, null),
        providerId: entry.id,
        modelId: null,
        label: entry.defaultModel?.name
          ? `${defaultModelLabel} (${entry.defaultModel.name})`
          : defaultModelLabel,
        detail: entry.defaultModel?.detail,
        providerName: entry.name,
        icon: entry.icon,
        disabledReason: providerDisabledReason(entry),
      }),
    )

  const results = () =>
    known
      .map((entry, index) => ({
        entry,
        index,
        score: scoreModelPickerSearch(
          {
            name: entry.name,
            description: entry.description,
            providerId: entry.providerId,
            providerName: providerById.get(entry.providerId)?.name ?? "",
            favorite: entry.favorite,
          },
          query,
        ),
      }))
      .filter((item): item is typeof item & { score: number } => item.score !== null)
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .map((item) => toRow(item.entry))

  const pinned = searching ? [] : orderedFavorites
  const others = searching
    ? results()
    : known
        .filter((entry) => !entry.favorite)
        .map(toRow)
        .filter((row) => favorites.length === 0 || row.key === selectedKey)
  const leading = searching ? [] : defaults
  const rows = [...leading, ...pinned, ...others]
  const enabledRows = rows.filter((row) => !row.disabledReason)
  const sharedNames = new Set(
    rows.map((row) => row.label).filter((label, index, labels) => labels.indexOf(label) !== index),
  )
  const reorderable = onFavoritesReorder !== undefined && pinned.length > 1
  const loading = loadingProviderIds.some((id) => !known.some((entry) => entry.providerId === id))

  const activeKey =
    (
      enabledRows.find((row) => row.key === chosenKey) ??
      enabledRows.find((row) => row.key === selectedKey) ??
      enabledRows[0]
    )?.key ?? null

  const optionId = (key: string) => `${baseId}-option-${key}`
  const shortcutOf = (row: Row) => {
    const index = searching ? -1 : rows.indexOf(row)
    return index >= 0 && index < 9 ? `${mac ? "ctrl+meta" : "ctrl+alt"}+${index + 1}` : undefined
  }

  React.useEffect(() => {
    if (!activeKey) return
    document.getElementById(`${baseId}-option-${activeKey}`)?.scrollIntoView({ block: "nearest" })
  }, [activeKey, baseId])

  const moveActive = (delta: 1 | -1) => {
    if (enabledRows.length === 0) return
    const index = enabledRows.findIndex((row) => row.key === activeKey)
    const next = (index + delta + enabledRows.length) % enabledRows.length
    setActiveKey(enabledRows[next]!.key)
  }

  const select = (row: Row) => {
    if (row.disabledReason) return
    onSelect({ providerId: row.providerId, modelId: row.modelId })
  }

  const commitOrder = async (order: ReadonlyArray<string>) => {
    const next = order.flatMap((key) => favorites.find((row) => row.key === key)?.model ?? [])
    setDraftOrder(order)
    try {
      await onFavoritesReorder?.(next)
    } finally {
      setDraftOrder(null)
    }
  }

  const moveFavorite = (delta: 1 | -1) => {
    const order = pinned.map((row) => row.key)
    const from = activeKey === null ? -1 : order.indexOf(activeKey)
    const to = from + delta
    if (from === -1 || to < 0 || to >= order.length) return
    const [moved] = order.splice(from, 1)
    order.splice(to, 0, moved!)
    setAnnouncement(`${pinned[from]!.label} moved to position ${to + 1} of ${order.length}.`)
    void commitOrder(order)
  }

  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return
    if (
      onCycleEffort &&
      (event.metaKey || event.ctrlKey) &&
      event.shiftKey &&
      !event.altKey &&
      (event.key === "/" || event.key === "?" || event.code === "Slash")
    ) {
      event.preventDefault()
      onCycleEffort()
      return
    }
    const target = rows.find((row) => {
      const shortcut = shortcutOf(row)
      return shortcut && matchesShortcut(event.nativeEvent, parseShortcut(shortcut))
    })
    if (target) {
      event.preventDefault()
      select(target)
    }
  }

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const delta = event.key === "ArrowDown" ? 1 : -1
      event.preventDefault()
      if (!event.altKey) moveActive(delta)
      else if (reorderable && draftOrder === null) moveFavorite(delta)
      return
    }
    if (event.key === "Enter" && !event.altKey) {
      const row = enabledRows.find((item) => item.key === activeKey)
      if (!row) return
      event.preventDefault()
      select(row)
    }
  }

  const rowProps = (row: Row) => ({
    id: optionId(row.key),
    row,
    active: row.key === activeKey,
    selected: row.key === selectedKey,
    showProvider: sharedNames.has(row.label),
    shortcut: shortcutOf(row),
    onActivate: () => {
      if (!row.disabledReason) setActiveKey(row.key)
    },
    onSelect: () => select(row),
  })

  return (
    <div
      data-slot="model-picker-content"
      className="flex min-h-0 w-full flex-col"
      onKeyDown={onPanelKeyDown}
    >
      <div
        className={cn(
          "flex min-h-0 flex-col overflow-hidden border border-border/60",
          SURFACE_BG[surface],
          shape.item,
        )}
      >
        <div className="mx-1 flex h-10 shrink-0 items-center gap-2.5 border-b border-border/60 px-2">
          <IconSearch aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={searchRef}
            data-slot="model-picker-search"
            type="text"
            role="combobox"
            aria-label="Search models"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeKey ? optionId(activeKey) : undefined}
            aria-describedby={reorderable ? reorderHintId : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search models"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveKey(null)
            }}
            onKeyDown={onSearchKeyDown}
            className="h-full min-w-0 flex-1 rounded-none bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground"
          />
          {reorderable ? (
            <span id={reorderHintId} hidden>
              Press Alt with the up or down arrow to move a favorite model.
            </span>
          ) : null}
          <span role="status" className="sr-only">
            {announcement}
          </span>
        </div>
        <div
          ref={listRef}
          data-slot="model-picker-list"
          className="relative max-h-72 min-h-16 overflow-y-auto overscroll-contain px-1 pt-1"
        >
          <ActiveRowHighlight
            containerRef={listRef}
            rowSelector="[data-slot=model-picker-row]"
            activeSelector="[data-slot=model-picker-row][data-active]"
            followPointer={false}
            className={shape.bg}
          />
          <div
            id={listboxId}
            role="listbox"
            aria-label={searching ? "Search results" : "Models"}
            className="relative"
          >
            {leading.map((row) => (
              <ModelPickerRow key={row.key} {...rowProps(row)} />
            ))}
            <Reorder.Group
              as="div"
              role="none"
              axis="y"
              values={pinned.map((row) => row.key)}
              onReorder={setDraftOrder}
            >
              {pinned.map((row) => (
                <FavoriteRow
                  key={row.key}
                  {...rowProps(row)}
                  reorderable={reorderable}
                  onDrop={() => {
                    if (draftOrder) void commitOrder(draftOrder)
                  }}
                />
              ))}
            </Reorder.Group>
            {others.map((row) => (
              <ModelPickerRow key={row.key} {...rowProps(row)} />
            ))}
          </div>
          {loading ? (
            <div
              role="status"
              className="flex h-9 items-center gap-2 px-2 text-body text-muted-foreground"
            >
              <Spinner aria-hidden="true" role={undefined} className="size-4" />
              Loading models…
            </div>
          ) : rows.length === 0 ? (
            <div role="status" className="flex h-9 items-center px-2 text-body text-muted-foreground">
              {searching ? "No models found" : "No models available"}
            </div>
          ) : null}
        </div>
        <div ref={actionsRef} className="relative flex shrink-0 flex-col p-1 pt-0">
          <ActiveRowHighlight
            containerRef={actionsRef}
            rowSelector="[data-model-picker-action]"
            className={shape.bg}
          />
          {onAddModels ? (
            <ModelPickerAction onClick={onAddModels}>
              <IconAdd aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex-1 text-muted-foreground">Add models</span>
              <IconArrowUpRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </ModelPickerAction>
          ) : null}
          {options ? (
            <>
              <div aria-hidden="true" className="my-1 h-px bg-border/60" />
              {options}
            </>
          ) : null}
        </div>
      </div>
      {onEdit || onCycleEffort ? (
        <div
          data-slot="model-picker-footer"
          className="flex shrink-0 items-center justify-between px-1 pt-1"
        >
          {onEdit ? (
            <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
              <IconSettings aria-hidden="true" />
              Edit
            </Button>
          ) : (
            <span />
          )}
          {onCycleEffort ? (
            <Button type="button" variant="ghost" size="sm" onClick={onCycleEffort}>
              <KbdGroup keys={CYCLE_EFFORT} aria-hidden="true" />
              Cycle effort
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function ModelPickerAction({ className, ...props }: React.ComponentProps<"button">) {
  const shape = usePopupShape()
  return (
    <button
      type="button"
      {...props}
      data-model-picker-action=""
      className={cn(
        "relative flex h-9 w-full cursor-pointer items-center gap-2 px-2 text-start text-body text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring",
        shape.item,
        className,
      )}
    />
  )
}

interface ModelPickerRowProps {
  id: string
  row: Row
  active: boolean
  selected: boolean
  showProvider: boolean
  shortcut?: string
  handle?: React.ReactNode
  onActivate(): void
  onSelect(): void
}

function FavoriteRow({
  reorderable,
  onDrop,
  ...props
}: ModelPickerRowProps & { reorderable: boolean; onDrop(): void }) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      as="div"
      role="none"
      value={props.row.key}
      dragListener={false}
      dragControls={controls}
      transition={spring.moderate}
      onDragEnd={onDrop}
      className="relative"
    >
      <ModelPickerRow
        {...props}
        handle={
          reorderable ? (
            <span
              aria-hidden="true"
              data-slot="model-picker-handle"
              onPointerDown={(event) => {
                event.preventDefault()
                controls.start(event)
              }}
              className="absolute inset-y-0 start-0 z-10 flex w-8 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
            >
              <IconReorder className="size-4" />
            </span>
          ) : null
        }
      />
    </Reorder.Item>
  )
}

function ModelPickerRow({
  id,
  row,
  active,
  selected,
  showProvider,
  shortcut,
  handle,
  onActivate,
  onSelect,
}: ModelPickerRowProps) {
  const shape = usePopupShape()
  const mac = useIsMac()
  const disabled = Boolean(row.disabledReason)
  const detail = row.disabledReason ?? row.detail
  return (
    <div
      role="none"
      data-slot="model-picker-row"
      data-active={active || undefined}
      data-disabled={disabled || undefined}
      onPointerMove={onActivate}
      className={cn("relative", shape.item)}
    >
      {handle}
      <div
        id={id}
        role="option"
        aria-selected={selected}
        aria-disabled={disabled || undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        data-slot="model-picker-option"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onSelect}
        className="flex h-9 cursor-pointer items-center gap-2 ps-8 pe-2 text-body aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
      >
        {row.icon ? (
          <span aria-hidden="true" className="inline-flex shrink-0 [&_svg]:size-4">
            {row.icon}
          </span>
        ) : null}
        <span
          id={`${id}-label`}
          className="truncate text-foreground"
          style={{ fontVariationSettings: selected ? fontWeights.semibold : fontWeights.normal }}
        >
          {row.label}
        </span>
        <span id={`${id}-description`} className="min-w-0 truncate text-caption text-muted-foreground">
          <span className={showProvider ? undefined : "sr-only"}>{row.providerName}</span>
          {detail ? (
            <>
              <span className={showProvider ? undefined : "sr-only"}> · </span>
              {detail}
            </>
          ) : null}
        </span>
        <span aria-hidden="true" className="ms-auto shrink-0 text-caption text-muted-foreground">
          {selected ? (
            <IconCheck className="size-4 text-foreground" />
          ) : shortcut && !disabled ? (
            formatShortcut(shortcut, mac).join(mac ? "" : "+")
          ) : null}
        </span>
      </div>
    </div>
  )
}

export { ModelPicker, ModelPickerAction }
