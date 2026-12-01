"use client"

import * as React from "react"
import { IconCheckmark1Small } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCheckmark1Small"
import { IconMagnifyingGlass } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconMagnifyingGlass"
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium"
import { IconStar } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconStar"
import { IconStar as IconStarFilled } from "@central-icons-react/round-filled-radius-3-stroke-2/IconStar"
import { cn } from "cn"

import { Badge } from "./badge"
import { ComposerControl, type ComposerControlProps } from "./composer"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Spinner } from "./spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"
import { scoreModelPickerSearch } from "./model-picker-search"

export interface ModelPickerProvider {
  id: string
  name: string
  icon?: React.ReactNode
  status?: string
  disabled?: boolean
  /** Model the default choice resolves to, shown as "Default (name)". */
  defaultModel?: { name: string; description?: string }
  /** Set false to omit the "Default" row, e.g. when another entry already offers the same default. */
  defaultOption?: boolean
}

export interface ModelPickerModel {
  id: string
  providerId: string
  name: string
  description?: string
  favorite: boolean
  badges?: ReadonlyArray<string>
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
  onFavoriteChange?(model: ModelPickerModel, favorite: boolean): void
  /** Providers still selectable; every other provider is locked. */
  lockedProviderIds?: ReadonlyArray<string> | null
  loadingProviderIds?: ReadonlyArray<string>
  defaultModelLabel?: string
  placeholder?: string
  disabled?: boolean
  open?: boolean
  onOpenChange?(open: boolean): void
  footer?: React.ReactNode
  triggerProps?: ModelPickerTriggerProps
  /** Shows a "+" button at the end of the provider rail. The picker closes before it runs. */
  onAddProvider?(): void
  addProviderLabel?: string
  /** Muted text after the model name in the trigger, e.g. the reasoning level. */
  triggerDetail?: string
  /** Pane beside the list for the highlighted row (e.g. its reasoning settings). Return null to hide it. */
  renderDetail?(row: ModelPickerValue): React.ReactNode
}

const FAVORITES = "favorites"
const LOCKED_REASON = "Locked to this mission"

interface Row {
  key: string
  providerId: string
  modelId: string | null
  label: string
  description?: string
  badges: ReadonlyArray<string>
  model?: ModelPickerModel
  providerName?: string
  disabledReason?: string
}

interface Group {
  id: string
  label?: string
  rows: Row[]
  loading?: boolean
}

const railItemClassName =
  "relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none motion-safe:transition-colors hover:bg-popover hover:text-popover-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-popover aria-pressed:text-popover-foreground aria-pressed:shadow-sm aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent dark:aria-pressed:bg-input/60 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5"

function rowKey(providerId: string, modelId: string | null) {
  return JSON.stringify([providerId, modelId])
}

function ModelPicker({
  providers,
  models,
  value,
  onValueChange,
  onFavoriteChange,
  lockedProviderIds = null,
  loadingProviderIds = [],
  defaultModelLabel = "Default",
  placeholder = "Select model",
  disabled = false,
  open: openProp,
  onOpenChange,
  footer,
  triggerProps,
  onAddProvider,
  addProviderLabel = "Add provider",
  triggerDetail,
  renderDetail,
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
    [openProp, onOpenChange]
  )

  const provider = value
    ? providers.find((entry) => entry.id === value.providerId)
    : undefined
  const model =
    value && value.modelId !== null
      ? models.find(
          (entry) =>
            entry.providerId === value.providerId && entry.id === value.modelId
        )
      : undefined
  const modelLabel = !value
    ? placeholder
    : value.modelId === null
      ? provider?.defaultModel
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
        className="h-96 max-h-(--available-height) w-[30rem] max-w-[calc(100vw-1rem)] flex-row gap-0 overflow-hidden rounded-xl p-0 motion-reduce:animate-none"
        initialFocus={searchRef}
      >
        <ModelPickerPanel
          providers={providers}
          models={models}
          value={value}
          lockedProviderIds={lockedProviderIds}
          loadingProviderIds={loadingProviderIds}
          defaultModelLabel={defaultModelLabel}
          footer={footer}
          addProviderLabel={addProviderLabel}
          onAddProvider={
            onAddProvider
              ? () => {
                  setOpen(false)
                  onAddProvider()
                }
              : undefined
          }
          searchRef={searchRef}
          renderDetail={renderDetail}
          onDismiss={() => setOpen(false)}
          onFavoriteChange={onFavoriteChange}
          onSelect={(next) => {
            onValueChange(next)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

interface PanelProps {
  providers: ReadonlyArray<ModelPickerProvider>
  models: ReadonlyArray<ModelPickerModel>
  value: ModelPickerValue | null
  lockedProviderIds: ReadonlyArray<string> | null
  loadingProviderIds: ReadonlyArray<string>
  defaultModelLabel: string
  footer?: React.ReactNode
  addProviderLabel: string
  onAddProvider?(): void
  searchRef: React.RefObject<HTMLInputElement | null>
  renderDetail?(row: ModelPickerValue): React.ReactNode
  onDismiss(): void
  onFavoriteChange?(model: ModelPickerModel, favorite: boolean): void
  onSelect(value: ModelPickerValue): void
}

function ModelPickerPanel({
  providers,
  models,
  value,
  lockedProviderIds,
  loadingProviderIds,
  defaultModelLabel,
  footer,
  addProviderLabel,
  onAddProvider,
  searchRef,
  renderDetail,
  onDismiss,
  onFavoriteChange,
  onSelect,
}: PanelProps) {
  const baseId = React.useId()
  const listboxId = `${baseId}-listbox`
  const railRef = React.useRef<HTMLDivElement>(null)
  const [query, setQuery] = React.useState("")

  const providerById = React.useMemo(
    () => new Map(providers.map((entry) => [entry.id, entry])),
    [providers]
  )

  const lockReason = React.useCallback(
    (providerId: string) =>
      lockedProviderIds !== null && !lockedProviderIds.includes(providerId)
        ? LOCKED_REASON
        : undefined,
    [lockedProviderIds]
  )

  const defaultView = () =>
    [value?.providerId, ...(lockedProviderIds ?? [])].find(
      (id) => id !== undefined && providerById.has(id) && !lockReason(id)
    ) ??
    providers[0]?.id ??
    FAVORITES

  const [chosenView, setView] = React.useState<string>(defaultView)
  // Providers can be replaced while the picker is open (e.g. once models load), so a view that vanished falls back.
  const view =
    chosenView === FAVORITES || providerById.has(chosenView) ? chosenView : defaultView()

  const providerDisabledReason = React.useCallback(
    (providerId: string) => {
      const locked = lockReason(providerId)
      if (locked) return locked
      const entry = providerById.get(providerId)
      if (entry?.disabled) return entry.status ?? "Unavailable"
      return undefined
    },
    [lockReason, providerById]
  )

  const toRow = React.useCallback(
    (entry: ModelPickerModel, showProvider: boolean): Row => ({
      key: rowKey(entry.providerId, entry.id),
      providerId: entry.providerId,
      modelId: entry.id,
      label: entry.name,
      description: entry.description,
      badges: entry.badges ?? [],
      model: entry,
      providerName: showProvider
        ? providerById.get(entry.providerId)?.name
        : undefined,
      disabledReason:
        providerDisabledReason(entry.providerId) ?? entry.disabledReason,
    }),
    [providerById, providerDisabledReason]
  )

  const groups = React.useMemo<Group[]>(() => {
    const searching = query.trim().length > 0
    if (searching) {
      const ranked = models
        .filter((entry) => providerById.has(entry.providerId))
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
            query
          ),
        }))
        .filter(
          (item): item is typeof item & { score: number } => item.score !== null
        )
        .sort((a, b) => a.score - b.score || a.index - b.index)
      return [
        {
          id: "results",
          rows: ranked.map((item) => toRow(item.entry, true)),
        },
      ]
    }
    if (view === FAVORITES) {
      return providers
        .map((entry) => ({
          id: entry.id,
          label: entry.name,
          rows: models
            .filter((item) => item.favorite && item.providerId === entry.id)
            .map((item) => toRow(item, false)),
        }))
        .filter((group) => group.rows.length > 0)
    }
    const entry = providerById.get(view)
    if (!entry) return []
    const disabledReason = providerDisabledReason(entry.id)
    return [
      {
        id: entry.id,
        loading: loadingProviderIds.includes(entry.id),
        rows: [
          ...(entry.defaultOption === false
            ? []
            : [
                {
                  key: rowKey(entry.id, null),
                  providerId: entry.id,
                  modelId: null,
                  label: entry.defaultModel
                    ? `${defaultModelLabel} (${entry.defaultModel.name})`
                    : defaultModelLabel,
                  description:
                    entry.status ??
                    entry.defaultModel?.description ??
                    `Use ${entry.name}'s default model`,
                  badges: [],
                  disabledReason,
                },
              ]),
          ...models
            .filter((item) => item.providerId === entry.id)
            .map((item) => toRow(item, false)),
        ],
      },
    ]
  }, [
    query,
    view,
    models,
    providers,
    providerById,
    loadingProviderIds,
    defaultModelLabel,
    providerDisabledReason,
    toRow,
  ])

  const rows = React.useMemo(() => groups.flatMap((group) => group.rows), [groups])
  const enabledRows = React.useMemo(
    () => rows.filter((row) => !row.disabledReason),
    [rows]
  )
  const selectedKey = value ? rowKey(value.providerId, value.modelId) : null

  const [chosenKey, setActiveKey] = React.useState<string | null>(null)
  const activeKey = React.useMemo(() => {
    if (chosenKey && enabledRows.some((row) => row.key === chosenKey)) return chosenKey
    const selected = enabledRows.find((row) => row.key === selectedKey)
    return (selected ?? enabledRows[0])?.key ?? null
  }, [chosenKey, enabledRows, selectedKey])

  const optionId = (key: string) =>
    `${baseId}-option-${rows.findIndex((row) => row.key === key)}`

  React.useEffect(() => {
    if (!activeKey) return
    const element = document.getElementById(optionId(activeKey))
    element?.scrollIntoView?.({ block: "nearest" })
  })

  const moveActive = (delta: 1 | -1) => {
    if (enabledRows.length === 0) return
    const index = enabledRows.findIndex((row) => row.key === activeKey)
    const next =
      index === -1
        ? delta === 1
          ? 0
          : enabledRows.length - 1
        : (index + delta + enabledRows.length) % enabledRows.length
    setActiveKey(enabledRows[next]!.key)
  }

  const select = (row: Row) => {
    if (row.disabledReason) return
    onSelect({ providerId: row.providerId, modelId: row.modelId })
  }

  const railEntries = React.useMemo(
    () => [
      { id: FAVORITES, name: "Favorites", disabledReason: undefined, note: undefined },
      ...providers.map((entry) => ({
        id: entry.id,
        name: entry.name,
        disabledReason: lockReason(entry.id),
        note: lockReason(entry.id) ?? entry.status,
      })),
    ],
    [providers, lockReason]
  )

  const focusRail = () => {
    const buttons = railRef.current?.querySelectorAll<HTMLButtonElement>(
      "button:not([aria-disabled=true])"
    )
    const pressed = railRef.current?.querySelector<HTMLButtonElement>(
      "button[aria-pressed=true]"
    )
    ;(pressed ?? buttons?.[0])?.focus()
  }

  const onRailKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === "ArrowRight") {
      event.preventDefault()
      searchRef.current?.focus()
      return
    }
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    )
      return
    const buttons = Array.from(
      railRef.current?.querySelectorAll<HTMLButtonElement>(
        "button:not([aria-disabled=true])"
      ) ?? []
    )
    if (buttons.length === 0) return
    event.preventDefault()
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? buttons.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
            buttons.length
    buttons[next]?.focus()
  }

  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // SAFETY: while the detail card is open the picker's own Escape handling defers to it, so the panel closes the picker and claims the key before surfaces around the composer (e.g. Ask AI) see it.
    if (event.key === "Escape") {
      event.preventDefault()
      onDismiss()
      return
    }
    if (event.target === searchRef.current) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key.length === 1 && event.key !== " ") {
      searchRef.current?.focus()
    }
  }

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      moveActive(event.key === "ArrowDown" ? 1 : -1)
      return
    }
    if (event.key === "Enter") {
      const row = enabledRows.find((item) => item.key === activeKey)
      if (row) {
        event.preventDefault()
        select(row)
      }
      return
    }
    if (
      (event.key === "ArrowLeft" && !event.shiftKey && query.length === 0) ||
      (event.key === "Tab" && event.shiftKey)
    ) {
      event.preventDefault()
      focusRail()
    }
  }

  const searching = query.trim().length > 0
  const activeRow = enabledRows.find((row) => row.key === activeKey)
  const detail =
    renderDetail && activeRow
      ? renderDetail({ providerId: activeRow.providerId, modelId: activeRow.modelId })
      : null
  const activeOptionId = activeKey ? optionId(activeKey) : undefined

  // SAFETY: the detail card lines up with the highlighted row but clears the whole picker horizontally, so it never covers the list on either side it flips to.
  const [detailAnchor, setDetailAnchor] = React.useState<{
    getBoundingClientRect(): DOMRect
    contextElement: Element
  } | null>(null)
  React.useLayoutEffect(() => {
    const row = activeOptionId ? document.getElementById(activeOptionId) : null
    const picker = row?.closest("[data-slot=popover-content]")
    setDetailAnchor(
      row && picker
        ? {
            contextElement: row,
            getBoundingClientRect() {
              const rowRect = row.getBoundingClientRect()
              const pickerRect = picker.getBoundingClientRect()
              return new DOMRect(pickerRect.x, rowRect.y, pickerRect.width, rowRect.height)
            },
          }
        : null
    )
  }, [activeOptionId, groups])

  return (
    <div
      data-slot="model-picker-content"
      className="flex min-h-0 w-full"
      onKeyDown={onPanelKeyDown}
    >
      <div
        ref={railRef}
        role="toolbar"
        aria-label="Providers"
        aria-orientation="vertical"
        data-slot="model-picker-rail"
        onKeyDown={onRailKeyDown}
        className="flex w-13 shrink-0 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto overscroll-contain border-r border-border/70 bg-muted/40 p-1.5 [scrollbar-width:none] dark:bg-muted/20"
      >
        {railEntries.map((entry, index) => {
          const providerEntry = providerById.get(entry.id)
          const pressed = !searching && view === entry.id
          const isTabStop = view === entry.id || (index === 0 && !providerById.has(view))
          const label = entry.note ? `${entry.name} (${entry.note})` : entry.name
          return (
            <React.Fragment key={entry.id}>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={pressed}
                      aria-disabled={entry.disabledReason ? true : undefined}
                      tabIndex={isTabStop ? 0 : -1}
                      data-slot="model-picker-rail-item"
                      onClick={() => {
                        if (entry.disabledReason) return
                        setQuery("")
                        setView(entry.id)
                        setActiveKey(null)
                      }}
                      className={railItemClassName}
                    />
                  }
                >
                  <span aria-hidden="true" className="inline-flex">
                    {entry.id === FAVORITES ? (
                      <IconStarFilled className="text-amber-500" />
                    ) : (
                      (providerEntry?.icon ?? (
                        <span className="text-xs font-semibold">
                          {entry.name.slice(0, 1)}
                        </span>
                      ))
                    )}
                  </span>
                  {loadingProviderIds.includes(entry.id) ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-1 right-1 size-1.5 rounded-full bg-primary motion-safe:animate-pulse"
                    />
                  ) : null}
                </TooltipTrigger>
                <TooltipContent side="right">{label}</TooltipContent>
              </Tooltip>
              {entry.id === FAVORITES ? (
                <div aria-hidden="true" className="my-0.5 h-px w-6 bg-border" />
              ) : null}
            </React.Fragment>
          )
        })}
        {onAddProvider ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={addProviderLabel}
                  tabIndex={-1}
                  data-slot="model-picker-rail-add"
                  onClick={onAddProvider}
                  className={railItemClassName}
                />
              }
            >
              <IconPlusMedium aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent side="right">{addProviderLabel}</TooltipContent>
          </Tooltip>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/70 px-3">
          <IconMagnifyingGlass
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground"
          />
          <input
            ref={searchRef}
            data-slot="model-picker-search"
            type="text"
            role="combobox"
            aria-label="Search models"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search models…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActiveKey(null)
            }}
            onKeyDown={onSearchKeyDown}
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-popover-foreground outline-none placeholder:text-muted-foreground/70"
          />
        </div>
        <div
          id={listboxId}
          role="listbox"
          aria-label={
            searching
              ? "Search results"
              : view === FAVORITES
                ? "Favorite models"
                : `${providerById.get(view)?.name ?? ""} models`
          }
          data-slot="model-picker-list"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
        >
          {groups.map((group) => (
            <div
              key={group.id}
              role="group"
              aria-label={group.label}
              className="flex flex-col gap-px not-first:mt-2"
            >
              {group.label ? (
                <div
                  aria-hidden="true"
                  className="px-2 pt-1 pb-1 text-xs font-medium text-muted-foreground"
                >
                  {group.label}
                </div>
              ) : null}
              {group.rows.map((row) => (
                <ModelPickerRow
                  key={row.key}
                  id={optionId(row.key)}
                  row={row}
                  active={row.key === activeKey}
                  selected={row.key === selectedKey}
                  onActivate={() => {
                    if (!row.disabledReason) setActiveKey(row.key)
                  }}
                  onSelect={() => select(row)}
                  onFavoriteChange={onFavoriteChange}
                />
              ))}
              {group.loading ? (
                <div
                  role="status"
                  className="flex items-center gap-2 px-2 py-2 text-sm text-muted-foreground"
                >
                  <Spinner aria-hidden="true" role={undefined} className="size-3.5" />
                  Loading models…
                </div>
              ) : null}
            </div>
          ))}
          {rows.length === 0 ? (
            <div
              role="status"
              className="flex h-full min-h-24 flex-col items-center justify-center gap-1 px-4 text-center text-sm text-muted-foreground"
            >
              {searching ? (
                <>
                  <span className="font-medium text-popover-foreground">No models found</span>
                  <span>Try another name or provider.</span>
                </>
              ) : view === FAVORITES ? (
                <>
                  <span className="font-medium text-popover-foreground">No favorites yet</span>
                  <span>Star a model to pin it here.</span>
                </>
              ) : (
                <span>No models available.</span>
              )}
            </div>
          ) : null}
        </div>
        {footer ? (
          <div
            data-slot="model-picker-footer"
            className="flex shrink-0 items-center gap-2 border-t border-border/70 px-2 py-1.5 text-sm"
          >
            {footer}
          </div>
        ) : null}
      </div>
      <Popover
        open={detail !== null && detailAnchor !== null}
        modal={false}
        onOpenChange={(next, details) => {
          // SAFETY: the card only closes with the picker; Escape it claims (focus outside the panel) dismisses the picker too. Outside presses stay with the picker, which knows clicks inside the list are not outside.
          if (!next && details.reason === "escape-key") onDismiss()
        }}
      >
        <PopoverContent
          aria-label="Model details"
          data-slot="model-picker-detail"
          anchor={detailAnchor}
          side="inline-end"
          align="start"
          sideOffset={8}
          alignOffset={-6}
          initialFocus={false}
          finalFocus={false}
          className="max-h-(--available-height) w-64 gap-0 overflow-y-auto overscroll-contain rounded-xl p-0 motion-reduce:animate-none"
        >
          {detail}
        </PopoverContent>
      </Popover>
    </div>
  )
}

function ModelPickerRow({
  id,
  row,
  active,
  selected,
  onActivate,
  onSelect,
  onFavoriteChange,
}: {
  id: string
  row: Row
  active: boolean
  selected: boolean
  onActivate(): void
  onSelect(): void
  onFavoriteChange?(model: ModelPickerModel, favorite: boolean): void
}) {
  const disabled = Boolean(row.disabledReason)
  const { model } = row
  const secondary = row.disabledReason ?? row.providerName ?? row.description
  return (
    <div
      role="none"
      data-active={active || undefined}
      data-disabled={disabled || undefined}
      className="group/row relative flex items-center rounded-lg motion-safe:transition-colors data-active:bg-muted dark:data-active:bg-muted/60"
    >
      <div
        id={id}
        role="option"
        aria-selected={selected}
        aria-disabled={disabled || undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={secondary ? `${id}-description` : undefined}
        data-slot="model-picker-option"
        onPointerMove={onActivate}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onSelect}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 ps-2.5 pe-1 aria-disabled:cursor-not-allowed aria-disabled:opacity-55"
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span id={`${id}-label`} className="truncate text-sm font-medium text-popover-foreground">
              {row.label}
            </span>
            {row.badges.map((badge) => (
              <Badge key={badge} variant="secondary" className="h-4 px-1.5 text-[0.625rem] uppercase">
                {badge}
              </Badge>
            ))}
          </div>
          {secondary ? (
            <div
              id={`${id}-description`}
              className={cn(
                "truncate text-xs text-muted-foreground",
                row.disabledReason && "italic"
              )}
            >
              {secondary}
            </div>
          ) : null}
        </div>
        {selected ? (
          <IconCheckmark1Small aria-hidden="true" className="size-4 shrink-0 text-popover-foreground" />
        ) : null}
      </div>
      {model && onFavoriteChange ? (
        <button
          type="button"
          aria-label={`${model.favorite ? "Unfavorite" : "Favorite"} ${model.name}`}
          aria-pressed={model.favorite}
          data-slot="model-picker-favorite"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onFavoriteChange(model, !model.favorite)}
          className={cn(
            "me-1 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground/60 outline-none motion-safe:transition-colors hover:bg-popover hover:text-popover-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:text-amber-500 dark:hover:bg-input/60",
            !model.favorite &&
              "opacity-0 group-hover/row:opacity-100 group-data-active/row:opacity-100 focus-visible:opacity-100"
          )}
        >
          {model.favorite ? (
            <IconStarFilled aria-hidden="true" className="size-3.5" />
          ) : (
            <IconStar aria-hidden="true" className="size-3.5" />
          )}
        </button>
      ) : null}
    </div>
  )
}

export { ModelPicker }
