"use client"

import * as React from "react"
import { Reorder, useDragControls } from "motion/react"

import { matchesShortcut, parseShortcut, useIsMac } from "../fluid/lib/shortcut"
import { spring } from "../fluid/lib/springs"

import type { ComposerControlProps } from "./composer"
import { scoreModelPickerSearch } from "./model-picker-search"
import {
  ModelPickerAction,
  ModelPickerEmptyView,
  ModelPickerHandleView,
  ModelPickerLoadingView,
  ModelPickerPanelView,
  ModelPickerRowView,
  ModelPickerTriggerView,
  type ModelPickerRowViewProps,
} from "./model-picker-view"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"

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
      <ModelPickerTriggerView
        aria-label={accessibleName}
        {...triggerProps}
        render={<PopoverTrigger />}
        disabled={disabled}
        icon={provider?.icon}
        label={modelLabel}
        detail={triggerDetail}
      />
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
  const mac = useIsMac()
  const listboxId = `${baseId}-listbox`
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
    label: row.label,
    detail: row.detail,
    providerName: row.providerName,
    icon: row.icon,
    disabledReason: row.disabledReason,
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
    <ModelPickerPanelView
      searchRef={searchRef}
      query={query}
      onQueryChange={(next) => {
        setQuery(next)
        setActiveKey(null)
      }}
      onSearchKeyDown={onSearchKeyDown}
      onKeyDown={onPanelKeyDown}
      listboxId={listboxId}
      listLabel={searching ? "Search results" : "Models"}
      activeOptionId={activeKey ? optionId(activeKey) : undefined}
      reorderable={reorderable}
      announcement={announcement}
      note={
        loading ? (
          <ModelPickerLoadingView />
        ) : rows.length === 0 ? (
          <ModelPickerEmptyView searching={searching} />
        ) : null
      }
      options={options}
      onAddModels={onAddModels}
      onEdit={onEdit}
      onCycleEffort={onCycleEffort}
    >
      {leading.map((row) => (
        <ModelPickerRowView key={row.key} {...rowProps(row)} />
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
            value={row.key}
            reorderable={reorderable}
            onDrop={() => {
              if (draftOrder) void commitOrder(draftOrder)
            }}
          />
        ))}
      </Reorder.Group>
      {others.map((row) => (
        <ModelPickerRowView key={row.key} {...rowProps(row)} />
      ))}
    </ModelPickerPanelView>
  )
}

function FavoriteRow({
  value,
  reorderable,
  onDrop,
  ...props
}: ModelPickerRowViewProps & { value: string; reorderable: boolean; onDrop(): void }) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      as="div"
      role="none"
      value={value}
      dragListener={false}
      dragControls={controls}
      transition={spring.moderate}
      onDragEnd={onDrop}
      className="relative"
    >
      <ModelPickerRowView
        {...props}
        handle={
          reorderable ? (
            <ModelPickerHandleView
              onPointerDown={(event) => {
                event.preventDefault()
                controls.start(event)
              }}
            />
          ) : null
        }
      />
    </Reorder.Item>
  )
}

export { ModelPicker, ModelPickerAction }
