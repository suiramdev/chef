"use client"

import * as React from "react"
import { IconReorder } from "@pixilui/icons/react/reorder"
import { Reorder, useDragControls } from "motion/react"

import { useShape } from "../fluid/lib/shape-context"
import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"

export interface SortableListProps extends Omit<React.ComponentProps<"ul">, "children"> {
  ids: ReadonlyArray<string>
  itemLabel(id: string): string
  onReorder(ids: ReadonlyArray<string>): Promise<void>
  disabled?: boolean
  children(id: string, handle: React.ReactNode, index: number): React.ReactNode
}

function SortableList({
  ids,
  itemLabel,
  onReorder,
  disabled = false,
  className,
  children,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: SortableListProps) {
  const hintId = React.useId()
  const [draft, setDraft] = React.useState<ReadonlyArray<string> | null>(null)
  const [announcement, setAnnouncement] = React.useState("")
  const order = draft
    ? [...ids].sort((left, right) => draft.indexOf(left) - draft.indexOf(right))
    : [...ids]
  const sortable = !disabled && ids.length > 1

  const commit = async (next: ReadonlyArray<string>) => {
    if (next.every((id, index) => id === ids[index])) {
      setDraft(null)
      return
    }
    setDraft(next)
    try {
      await onReorder(next)
    } finally {
      setDraft(null)
    }
  }

  const step = (id: string, delta: 1 | -1, handle: HTMLElement) => {
    const from = order.indexOf(id)
    const to = from + delta
    if (to < 0 || to >= order.length) return
    order.splice(from, 1)
    order.splice(to, 0, id)
    setAnnouncement(`${itemLabel(id)} moved to position ${to + 1} of ${order.length}.`)
    void commit(order)
    requestAnimationFrame(() => handle.focus())
  }

  return (
    <>
      <Reorder.Group
        as="ul"
        axis="y"
        values={order}
        onReorder={setDraft}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-slot="sortable-list"
        className={cn("divide-y", className)}
      >
        {order.map((id, index) => (
          <SortableItem
            key={id}
            id={id}
            label={itemLabel(id)}
            hintId={hintId}
            sortable={sortable}
            onDrop={() => void commit(order)}
            onStep={(delta, handle) => step(id, delta, handle)}
          >
            {(handle) => children(id, handle, index)}
          </SortableItem>
        ))}
      </Reorder.Group>
      <span id={hintId} hidden>
        Press the up or down arrow to move it.
      </span>
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </>
  )
}

function SortableItem({
  id,
  label,
  hintId,
  sortable,
  onDrop,
  onStep,
  children,
}: {
  id: string
  label: string
  hintId: string
  sortable: boolean
  onDrop(): void
  onStep(delta: 1 | -1, handle: HTMLElement): void
  children(handle: React.ReactNode): React.ReactNode
}) {
  const controls = useDragControls()
  const shape = useShape()
  const [dragging, setDragging] = React.useState(false)

  return (
    <Reorder.Item
      as="li"
      value={id}
      aria-label={label}
      dragListener={false}
      dragControls={controls}
      transition={spring.moderate}
      onDragStart={() => setDragging(true)}
      onDragEnd={() => {
        setDragging(false)
        onDrop()
      }}
      data-slot="sortable-item"
      data-dragging={dragging || undefined}
      className="relative bg-inherit data-dragging:z-10 data-dragging:shadow-surface-4"
    >
      {children(
        sortable ? (
          <button
            type="button"
            aria-label={`Move ${label}`}
            aria-describedby={hintId}
            data-slot="sortable-handle"
            onPointerDown={(event) => controls.start(event)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
              event.preventDefault()
              onStep(event.key === "ArrowUp" ? -1 : 1, event.currentTarget)
            }}
            className={cn(
              "inline-flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground outline-none transition-colors duration-80 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring active:cursor-grabbing",
              shape.item,
            )}
          >
            <IconReorder aria-hidden="true" className="size-4" />
          </button>
        ) : (
          <span aria-hidden="true" className="w-5 shrink-0" />
        ),
      )}
    </Reorder.Item>
  )
}

export { SortableList }
