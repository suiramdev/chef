"use client"

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible"
import { motion, useReducedMotion } from "motion/react"
import { createContext, useContext, useState, type HTMLAttributes, type ReactNode } from "react"
import { omit } from "../fluid/lib/omit"
import { spring } from "../fluid/lib/springs"
import { cn } from "../fluid/lib/utils"

type FoldState = { open: boolean; instant: boolean }

const FoldContext = createContext<FoldState>({ open: false, instant: false })

const InstantContext = createContext(false)

function useFoldSnap() {
  const instant = useContext(InstantContext)
  const reduced = useReducedMotion() ?? false
  return instant || reduced
}

function AgentFold({
  open,
  defaultOpen = false,
  onOpenChange,
  onKeyDownCapture,
  onPointerDownCapture,
  ...props
}: CollapsiblePrimitive.Root.Props) {
  const [instant, setInstant] = useState(false)
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const isOpen = open ?? internalOpen

  return (
    <InstantContext.Provider value={instant}>
      <FoldContext.Provider value={{ open: isOpen, instant }}>
        <CollapsiblePrimitive.Root
          data-instant={instant || undefined}
          open={isOpen}
          onOpenChange={(next, details) => {
            onOpenChange?.(next, details)
            if (details.isCanceled) return
            if (open === undefined) setInternalOpen(next)
          }}
          onKeyDownCapture={(event) => {
            setInstant(true)
            onKeyDownCapture?.(event)
          }}
          onPointerDownCapture={(event) => {
            setInstant(false)
            onPointerDownCapture?.(event)
          }}
          {...props}
        />
      </FoldContext.Provider>
    </InstantContext.Provider>
  )
}

function FoldBody({
  panelProps,
  children,
}: {
  panelProps: HTMLAttributes<HTMLDivElement>
  children?: ReactNode
}) {
  const { open } = useContext(FoldContext)
  const snap = useFoldSnap()
  const [present, setPresent] = useState(open)
  const [skipEnter, setSkipEnter] = useState(open)

  if (open && !present) setPresent(true)
  if (!open && present && snap) {
    setPresent(false)
    setSkipEnter(false)
  }

  const rest = omit(panelProps, ["hidden", "style"])

  return (
    <div {...rest} hidden={!open && !present}>
      {present ? (
        <motion.div
          className="overflow-hidden"
          initial={skipEnter || snap ? false : { height: 0 }}
          animate={{ height: open ? "auto" : 0 }}
          transition={
            snap
              ? { duration: 0 }
              : open
                ? spring.moderate
                : { ...spring.moderate.exit, ease: "easeIn" }
          }
          onAnimationComplete={() => {
            if (open) return
            setPresent(false)
            setSkipEnter(false)
          }}
        >
          {children}
        </motion.div>
      ) : null}
    </div>
  )
}

function AgentFoldPanel({
  children,
  ...props
}: Omit<CollapsiblePrimitive.Panel.Props, "keepMounted" | "render" | "hiddenUntilFound">) {
  return (
    <CollapsiblePrimitive.Panel
      keepMounted
      {...props}
      render={(panelProps) => <FoldBody panelProps={panelProps}>{children}</FoldBody>}
    />
  )
}

const AgentFoldTrigger = CollapsiblePrimitive.Trigger

export { AgentFold, AgentFoldPanel, AgentFoldTrigger, useFoldSnap }
