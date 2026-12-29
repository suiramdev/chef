"use client"

import * as React from "react"
import { IconAdd } from "@pixilui/icons/react/add"
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right"
import { IconCheck } from "@pixilui/icons/react/check"
import { IconReorder } from "@pixilui/icons/react/reorder"
import { IconSearch } from "@pixilui/icons/react/search"
import { IconSettings } from "@pixilui/icons/react/settings"

import { fontWeights } from "../fluid/lib/font-weight"
import { usePopupShape } from "../fluid/lib/shape-context"
import { formatShortcut, useIsMac } from "../fluid/lib/shortcut"
import { SURFACE_BG } from "../fluid/lib/surface-classes"
import { useSurface } from "../fluid/lib/surface-context"
import { cn } from "../fluid/lib/utils"

import { ActiveRowHighlight } from "./active-row-highlight"
import { Button } from "./button"
import { ComposerControl, type ComposerControlProps } from "./composer"
import { KbdGroup } from "./kbd"
import { Spinner } from "./spinner"

const CYCLE_EFFORT = "mod+shift+/"

type ModelPickerTriggerViewProps = Omit<ComposerControlProps, "children" | "chevron"> & {
  label: React.ReactNode
  detail?: string
}

function ModelPickerTriggerView({
  label,
  detail,
  "aria-describedby": describedBy,
  ...props
}: ModelPickerTriggerViewProps) {
  const detailId = React.useId()
  return (
    <ComposerControl
      {...props}
      aria-describedby={
        [describedBy, detail ? detailId : undefined].filter(Boolean).join(" ") || undefined
      }
      chevron
      data-slot="model-picker-trigger"
    >
      {label}
      {detail ? (
        <span className="font-normal text-muted-foreground">
          <span aria-hidden="true"> · </span>
          <span id={detailId}>{detail}</span>
        </span>
      ) : null}
    </ComposerControl>
  )
}

interface ModelPickerPanelViewProps {
  searchRef?: React.Ref<HTMLInputElement>
  query: string
  onQueryChange(query: string): void
  onSearchKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>
  listboxId: string
  listLabel: string
  activeOptionId?: string
  reorderable?: boolean
  announcement?: string
  note?: React.ReactNode
  options?: React.ReactNode
  onAddModels?(): void
  onEdit?(): void
  onCycleEffort?(): void
  children?: React.ReactNode
}

function ModelPickerPanelView({
  searchRef,
  query,
  onQueryChange,
  onSearchKeyDown,
  onKeyDown,
  listboxId,
  listLabel,
  activeOptionId,
  reorderable = false,
  announcement = "",
  note,
  options,
  onAddModels,
  onEdit,
  onCycleEffort,
  children,
}: ModelPickerPanelViewProps) {
  const reorderHintId = React.useId()
  const shape = usePopupShape()
  const surface = Math.min(useSurface() + 1, 8)
  const listRef = React.useRef<HTMLDivElement>(null)
  const actionsRef = React.useRef<HTMLDivElement>(null)
  return (
    <div
      data-slot="model-picker-content"
      className="flex min-h-0 w-full flex-col"
      onKeyDown={onKeyDown}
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
            aria-activedescendant={activeOptionId}
            aria-describedby={reorderable ? reorderHintId : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Search models"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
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
          <div id={listboxId} role="listbox" aria-label={listLabel} className="relative">
            {children}
          </div>
          {note}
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

function ModelPickerLoadingView() {
  return (
    <div
      role="status"
      className="flex h-9 items-center gap-2 px-2 text-body text-muted-foreground"
    >
      <Spinner aria-hidden="true" role={undefined} className="size-4" />
      Loading models…
    </div>
  )
}

function ModelPickerEmptyView({ searching = false }: { searching?: boolean }) {
  return (
    <div role="status" className="flex h-9 items-center px-2 text-body text-muted-foreground">
      {searching ? "No models found" : "No models available"}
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

function ModelPickerHandleView({
  onPointerDown,
}: {
  onPointerDown?: React.PointerEventHandler<HTMLSpanElement>
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="model-picker-handle"
      onPointerDown={onPointerDown}
      className="absolute inset-y-0 start-0 z-10 flex w-8 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
    >
      <IconReorder className="size-4" />
    </span>
  )
}

interface ModelPickerRowViewProps {
  id: string
  label: string
  detail?: string
  providerName: string
  icon?: React.ReactNode
  disabledReason?: string
  active?: boolean
  selected?: boolean
  showProvider?: boolean
  shortcut?: string
  handle?: React.ReactNode
  onActivate?(): void
  onSelect?(): void
}

function ModelPickerRowView({
  id,
  label,
  detail: modelDetail,
  providerName,
  icon,
  disabledReason,
  active = false,
  selected = false,
  showProvider = false,
  shortcut,
  handle,
  onActivate,
  onSelect,
}: ModelPickerRowViewProps) {
  const shape = usePopupShape()
  const mac = useIsMac()
  const disabled = Boolean(disabledReason)
  const detail = disabledReason ?? modelDetail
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
        {icon ? (
          <span aria-hidden="true" className="inline-flex shrink-0 [&_svg]:size-4">
            {icon}
          </span>
        ) : null}
        <span
          id={`${id}-label`}
          className="truncate text-foreground"
          style={{ fontVariationSettings: selected ? fontWeights.semibold : fontWeights.normal }}
        >
          {label}
        </span>
        <span id={`${id}-description`} className="min-w-0 truncate text-caption text-muted-foreground">
          <span className={showProvider ? undefined : "sr-only"}>{providerName}</span>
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

export {
  ModelPickerAction,
  ModelPickerEmptyView,
  ModelPickerHandleView,
  ModelPickerLoadingView,
  ModelPickerPanelView,
  ModelPickerRowView,
  ModelPickerTriggerView,
}
export type { ModelPickerPanelViewProps, ModelPickerRowViewProps, ModelPickerTriggerViewProps }
