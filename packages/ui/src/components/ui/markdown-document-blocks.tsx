"use client"

import * as React from "react"
import { IconArrowDown } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowDown"
import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp"
import { IconArrowsRepeat } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowsRepeat"
import { IconDotGrid2x3 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconDotGrid2x3"
import { IconPlusMedium } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconPlusMedium"
import { IconSparklesTwo } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSparklesTwo"
import { IconSquareBehindSquare1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconSquareBehindSquare1"
import { IconTrashCan } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTrashCan"
import { $isCodeNode } from "@lexical/code"
import { $isListNode } from "@lexical/list"
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext"
import { DraggableBlockPlugin_EXPERIMENTAL } from "@lexical/react/LexicalDraggableBlockPlugin"
import { $isHeadingNode, $isQuoteNode } from "@lexical/rich-text"
import { $isTableNode } from "@lexical/table"
import { mergeRegister } from "@lexical/utils"
import {
  $createParagraphNode,
  $createTextNode,
  $getNearestNodeFromDOMNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $parseSerializedNode,
  COMMAND_PRIORITY_LOW,
  KEY_DOWN_COMMAND,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type SerializedElementNode,
  type SerializedLexicalNode,
} from "lexical"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu"

type BlockOption = {
  label: string
  glyph: React.JSX.Element
  apply(editor: LexicalEditor): void
}

const mac =
  typeof navigator !== "undefined" && navigator.platform.startsWith("Mac")
const mod = mac ? "⌘" : "Ctrl+"
const shiftMod = mac ? "⇧⌘" : "Ctrl+Shift+"

function $blockLabel(node: LexicalNode) {
  if ($isHeadingNode(node)) return `Heading ${node.getTag().slice(1)}`
  if ($isListNode(node))
    return { bullet: "Bulleted list", number: "Numbered list", check: "To-do list" }[
      node.getListType()
    ]
  if ($isQuoteNode(node)) return "Quote"
  if ($isCodeNode(node)) return "Code block"
  if ($isTableNode(node)) return "Table"

  return "Text"
}

function $serialize(node: LexicalNode): SerializedLexicalNode {
  const json = node.exportJSON()

  if ($isElementNode(node))
    (json as SerializedElementNode).children = node.getChildren().map($serialize)

  return json
}

/** Selects the whole block so block-type commands apply to all of it. */
function $selectBlock(node: LexicalNode) {
  if (!$isElementNode(node)) return node.selectNext()

  const { anchor } = node.selectStart()
  const selection = node.selectEnd()
  selection.anchor.set(anchor.key, anchor.offset, anchor.type)

  return selection
}

function $caretBlock() {
  const selection = $getSelection()

  return $isRangeSelection(selection)
    ? selection.anchor.getNode().getTopLevelElement()
    : null
}

const blockActions = {
  duplicate(node: LexicalNode) {
    const copy = $parseSerializedNode($serialize(node))
    node.insertAfter(copy)
    if ($isElementNode(copy)) copy.selectEnd()
  },
  moveUp(node: LexicalNode) {
    node.getPreviousSibling()?.insertBefore(node)
  },
  moveDown(node: LexicalNode) {
    node.getNextSibling()?.insertAfter(node)
  },
  delete(node: LexicalNode) {
    const neighbour = node.getPreviousSibling() ?? node.getNextSibling()
    node.remove()

    if ($getRoot().isEmpty()) $getRoot().append($createParagraphNode()).selectEnd()
    else if ($isElementNode(neighbour)) neighbour.selectEnd()
  },
}

type Open = { key: NodeKey; label: string; first: boolean; last: boolean }

function $openState(node: LexicalNode): Open {
  return {
    key: node.getKey(),
    label: $blockLabel(node),
    first: !node.getPreviousSibling(),
    last: !node.getNextSibling(),
  }
}

function BlockHandlePlugin({
  anchor,
  options,
  onAsk,
  askShortcut,
}: {
  anchor: HTMLElement
  options: ReadonlyArray<BlockOption>
  onAsk?: () => void
  askShortcut?: string
}) {
  const [editor] = useLexicalComposerContext()
  const handle = React.useRef<HTMLDivElement>(null)
  const line = React.useRef<HTMLDivElement>(null)
  const hovered = React.useRef<HTMLElement | null>(null)
  const [open, setOpen] = React.useState<Open | null>(null)

  const isOnMenu = React.useCallback(
    (element: HTMLElement) => !!handle.current?.contains(element),
    []
  )

  const openFor = React.useCallback(
    (key: NodeKey | null | undefined) =>
      setOpen(
        editor.read(() => {
          const node = key ? $getNodeByKey(key) : null

          return node && $openState(node)
        })
      ),
    [editor]
  )

  const run = React.useCallback(
    (key: NodeKey, action: (node: LexicalNode) => void) =>
      editor.update(() => {
        const node = $getNodeByKey(key)

        if (node) action(node)
      }),
    [editor]
  )

  React.useEffect(
    () =>
      mergeRegister(
        editor.registerCommand(
          KEY_DOWN_COMMAND,
          (event) => {
            if (!(event.metaKey || event.ctrlKey) || event.altKey) return false

            const key = event.key.toLowerCase()
            const block = $caretBlock()

            if (!block) return false

            if (key === "/" && !event.shiftKey) setOpen($openState(block))
            else if (key === "d" && !event.shiftKey) blockActions.duplicate(block)
            else if (key === "arrowup" && event.shiftKey) blockActions.moveUp(block)
            else if (key === "arrowdown" && event.shiftKey)
              blockActions.moveDown(block)
            else return false

            event.preventDefault()

            return true
          },
          COMMAND_PRIORITY_LOW
        )
      ),
    [editor]
  )

  function close() {
    setOpen(null)
    editor.focus()
  }

  function addBelow() {
    const element = hovered.current

    if (!element) return
    editor.update(() => {
      const node = $getNearestNodeFromDOMNode(element)?.getTopLevelElement()

      if (!node) return

      const empty = $isParagraphNode(node) && node.getTextContentSize() === 0
      const paragraph = empty ? node : $createParagraphNode()

      if (!empty) node.insertAfter(paragraph)
      paragraph.append($createTextNode("/")).selectEnd()
    })
    editor.focus()
  }

  const blockAnchor = React.useMemo(
    () =>
      open && {
        getBoundingClientRect: () => {
          const element = editor.getElementByKey(open.key)
          const box = element?.getBoundingClientRect() ?? new DOMRect()

          return new DOMRect(box.left - 28, box.top, 20, 24)
        },
      },
    [editor, open]
  )

  return (
    <>
      <DraggableBlockPlugin_EXPERIMENTAL
        anchorElem={anchor}
        menuRef={handle}
        targetLineRef={line}
        isOnMenu={isOnMenu}
        onElementChanged={(element) => {
          hovered.current = element
        }}
        menuComponent={
          <div
            ref={handle}
            data-slot="markdown-document-handle"
            className="absolute top-0 left-0 flex items-center text-muted-foreground opacity-0 will-change-transform"
          >
            <button
              type="button"
              tabIndex={-1}
              aria-label="Add block below"
              onClick={addBelow}
              className="flex h-6 w-5 items-center justify-center rounded-md hover:bg-accent hover:text-foreground [&_svg]:size-4"
            >
              <IconPlusMedium aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Drag to move, click for block actions"
              aria-keyshortcuts={mac ? "Meta+/" : "Control+/"}
              onClick={(event) => {
                // The opening click would otherwise reach the menu as an outside press.
                event.stopPropagation()
                const element = hovered.current

                openFor(
                  element &&
                    editor.read(() =>
                        $getNearestNodeFromDOMNode(element)
                          ?.getTopLevelElement()
                          ?.getKey()
                      )
                )
              }}
              className="flex h-6 w-5 cursor-grab items-center justify-center rounded-md hover:bg-accent hover:text-foreground active:cursor-grabbing [&_svg]:size-4"
            >
              <IconDotGrid2x3 aria-hidden="true" />
            </button>
          </div>
        }
        targetLineComponent={
          <div
            ref={line}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 h-1 rounded-full bg-primary opacity-0 will-change-transform"
          />
        }
      />
      <DropdownMenu
        open={open !== null}
        onOpenChange={(next) => {
          if (!next) close()
        }}
      >
        {/* The grip can't be the trigger (it opens on mousedown, which would fight the drag), but
            Base UI needs one to attach the Turn into submenu to this menu. */}
        <DropdownMenuTrigger
          nativeButton={false}
          render={<span hidden />}
        />
        <DropdownMenuContent
          anchor={blockAnchor || undefined}
          side="left"
          align="start"
          sideOffset={6}
          finalFocus={false}
          className="w-60"
        >
          {open && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel>{open.label}</DropdownMenuLabel>
              </DropdownMenuGroup>
              {open.label !== "Table" && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <IconArrowsRepeat aria-hidden="true" />
                    Turn into
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-48">
                    {options.map((option) => (
                      <DropdownMenuItem
                        key={option.label}
                        onClick={() => {
                          editor.update(() => {
                            const node = $getNodeByKey(open.key)

                            if (node) $selectBlock(node)
                          })
                          option.apply(editor)
                        }}
                      >
                        {option.glyph}
                        {option.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              <DropdownMenuItem
                onClick={() => run(open.key, blockActions.duplicate)}
              >
                <IconSquareBehindSquare1 aria-hidden="true" />
                Duplicate
                <DropdownMenuShortcut>{`${mod}D`}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={open.first}
                onClick={() => run(open.key, blockActions.moveUp)}
              >
                <IconArrowUp aria-hidden="true" />
                Move up
                <DropdownMenuShortcut>{`${shiftMod}↑`}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={open.last}
                onClick={() => run(open.key, blockActions.moveDown)}
              >
                <IconArrowDown aria-hidden="true" />
                Move down
                <DropdownMenuShortcut>{`${shiftMod}↓`}</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => run(open.key, blockActions.delete)}
              >
                <IconTrashCan aria-hidden="true" />
                Delete
              </DropdownMenuItem>
              {onAsk && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      run(open.key, $selectBlock)
                      setOpen(null)
                      editor.focus(onAsk)
                    }}
                  >
                    <IconSparklesTwo aria-hidden="true" />
                    Ask AI
                    {askShortcut && (
                      <DropdownMenuShortcut>{askShortcut}</DropdownMenuShortcut>
                    )}
                  </DropdownMenuItem>
                </>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

export { BlockHandlePlugin, type BlockOption }
