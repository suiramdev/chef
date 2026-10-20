"use client"

import * as React from "react"
import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin"
import { LexicalComposer } from "@lexical/react/LexicalComposer"
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext"
import { ContentEditable } from "@lexical/react/LexicalContentEditable"
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary"
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin"
import { PlainTextPlugin } from "@lexical/react/LexicalPlainTextPlugin"
import { mergeRegister } from "@lexical/utils"
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  BLUR_COMMAND,
  COMMAND_PRIORITY_HIGH,
  DecoratorNode,
  FOCUS_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  KEY_TAB_COMMAND,
  PASTE_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  type LexicalEditor,
  type LexicalNode,
  type NodeKey,
  type ParagraphNode,
  type SerializedLexicalNode,
  type Spread,
} from "lexical"
import { cn } from "cn"

import { ComposerMention, type ComposerMentionData } from "./composer"
import { ScrollArea } from "./scroll-area"

type ComposerEditorMention = {
  start: number
  end: number
  mention: ComposerMentionData
}

type ComposerEditorValue = {
  text: string
  mentions: ReadonlyArray<ComposerEditorMention>
}

type ComposerTrigger = {
  character: "@" | "/" | "#"
  query: string
  getAnchorRect(): DOMRect | null
} | null

type ComposerMenuKey = "ArrowUp" | "ArrowDown" | "Enter" | "Tab" | "Escape"

interface ComposerEditorHandle {
  focus(): void
  clear(): void
  setValue(value: ComposerEditorValue): void
  insertMention(mention: ComposerMentionData): void
  removeTrigger(): void
}

type SerializedComposerMentionNode = Spread<
  { mention: ComposerMentionData },
  SerializedLexicalNode
>

class ComposerMentionNode extends DecoratorNode<React.ReactNode> {
  __mention: ComposerMentionData

  static getType(): string {
    return "composer-mention"
  }

  static clone(node: ComposerMentionNode): ComposerMentionNode {
    return new ComposerMentionNode(node.__mention, node.__key)
  }

  static importJSON(
    serialized: SerializedComposerMentionNode
  ): ComposerMentionNode {
    return new ComposerMentionNode(serialized.mention)
  }

  constructor(mention: ComposerMentionData, key?: NodeKey) {
    super(key)
    this.__mention = mention
  }

  exportJSON(): SerializedComposerMentionNode {
    return { ...super.exportJSON(), mention: this.__mention }
  }

  createDOM(): HTMLElement {
    const element = document.createElement("span")
    element.dataset.slot = "composer-editor-mention"
    return element
  }

  updateDOM(): false {
    return false
  }

  getTextContent(): string {
    return this.__mention.text
  }

  isInline(): true {
    return true
  }

  isKeyboardSelectable(): false {
    return false
  }

  decorate(): React.ReactNode {
    return (
      <ComposerMention
        mention={this.__mention}
        focusable={false}
        className="transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] starting:opacity-0 motion-safe:starting:scale-96 motion-reduce:transition-opacity"
      />
    )
  }
}

function $isComposerMentionNode(
  node: LexicalNode | null | undefined
): node is ComposerMentionNode {
  return node instanceof ComposerMentionNode
}

function $readValue(): ComposerEditorValue {
  let text = ""
  const mentions: ComposerEditorMention[] = []

  $getRoot()
    .getChildren()
    .forEach((block, index) => {
      if (index > 0) text += "\n"
      if (!$isElementNode(block)) {
        text += block.getTextContent()
        return
      }

      for (const child of block.getChildren()) {
        if ($isComposerMentionNode(child)) {
          const mention = child.__mention
          mentions.push({
            start: text.length,
            end: text.length + mention.text.length,
            mention,
          })
        }
        text += child.getTextContent()
      }
    })

  return { text, mentions }
}

function $appendText(paragraph: ParagraphNode, text: string) {
  text.split("\n").forEach((line, index) => {
    if (index > 0) paragraph.append($createLineBreakNode())
    if (line.length > 0) paragraph.append($createTextNode(line))
  })
}

function $writeValue(value: ComposerEditorValue): ParagraphNode {
  const root = $getRoot()
  root.clear()
  const paragraph = $createParagraphNode()
  const written = new Set<string>()
  let cursor = 0

  for (const entry of [...value.mentions].sort((a, b) => a.start - b.start)) {
    if (entry.start < cursor || entry.end < entry.start) continue
    if (written.has(entry.mention.key)) continue
    written.add(entry.mention.key)
    $appendText(paragraph, value.text.slice(cursor, entry.start))
    paragraph.append(new ComposerMentionNode(entry.mention))
    cursor = entry.end
  }

  $appendText(paragraph, value.text.slice(cursor))
  root.append(paragraph)
  return paragraph
}

type ActiveTrigger = {
  character: "@" | "/" | "#"
  query: string
  key: NodeKey
  start: number
  end: number
}

const mentionTrigger = /(?:^|[\s\p{P}])@([^\s@]*)$/u
const skillTrigger = /(?:^|\s)\/([^\s/]*)$/u
const threadTrigger = /(?:^|\s)#([^\s#]*)$/u

function $readTrigger(): ActiveTrigger | null {
  const selection = $getSelection()
  if (
    !$isRangeSelection(selection) ||
    !selection.isCollapsed() ||
    selection.anchor.type !== "text"
  ) {
    return null
  }

  const node = selection.anchor.getNode()
  if (!$isTextNode(node)) return null

  const end = selection.anchor.offset
  const before = node.getTextContent().slice(0, end)

  for (const [character, pattern] of [
    ["@", mentionTrigger],
    ["/", skillTrigger],
    ["#", threadTrigger],
  ] as const) {
    const match = pattern.exec(before)
    if (match === null) continue

    const query = match[1]!
    const start = end - query.length - 1
    if (start === 0) {
      const previous = node.getPreviousSibling()
      if (previous !== null && !$isLineBreakNode(previous)) return null
    }

    return { character, query, key: node.getKey(), start, end }
  }

  return null
}

function triggerRect(
  editor: LexicalEditor,
  trigger: ActiveTrigger
): DOMRect | null {
  const element = editor.getElementByKey(trigger.key)
  const text = element?.firstChild
  if (!element || !text || text.nodeType !== Node.TEXT_NODE) return null

  const length = text.textContent?.length ?? 0
  const start = Math.min(trigger.start, length)
  const range = element.ownerDocument.createRange()
  range.setStart(text, start)
  range.setEnd(text, Math.min(start + 1, length))
  return range.getBoundingClientRect()
}

function isFocused(editor: LexicalEditor) {
  const root = editor.getRootElement()
  return root !== null && root.ownerDocument.activeElement === root
}

type ComposerEditorProps = {
  ref?: React.Ref<ComposerEditorHandle>
  value?: ComposerEditorValue
  onChange?: (value: ComposerEditorValue) => void
  onTriggerChange?: (trigger: ComposerTrigger) => void
  onMenuKey?: (key: ComposerMenuKey) => boolean
  onSubmit?: () => void
  onPasteFiles?: (files: File[]) => void
  placeholder?: string
  disabled?: boolean
  busy?: boolean
  autoFocus?: boolean
  id?: string
  className?: string
  "aria-label"?: string
  "aria-labelledby"?: string
  "aria-describedby"?: string
  "aria-invalid"?: React.AriaAttributes["aria-invalid"]
  "aria-expanded"?: boolean
  "aria-controls"?: string
  "aria-activedescendant"?: string
}

type ComposerEditorCallbacks = Pick<
  ComposerEditorProps,
  "onChange" | "onTriggerChange" | "onMenuKey" | "onSubmit" | "onPasteFiles"
>

function ComposerEditorBridge({
  handle,
  callbacks,
  disabled,
}: {
  handle: React.Ref<ComposerEditorHandle> | undefined
  callbacks: React.RefObject<ComposerEditorCallbacks>
  disabled: boolean
}) {
  const [editor] = useLexicalComposerContext()
  const trigger = React.useRef<ActiveTrigger | null>(null)

  React.useEffect(() => {
    editor.setEditable(!disabled)
  }, [editor, disabled])

  React.useImperativeHandle(
    handle,
    () => {
      return {
        focus: () => editor.focus(),
        clear: () =>
          editor.update(
            () => $writeValue({ text: "", mentions: [] }).selectEnd(),
            { tag: isFocused(editor) ? undefined : SKIP_DOM_SELECTION_TAG }
          ),
        setValue: (value) =>
          editor.update(() => $writeValue(value).selectEnd(), {
            tag: isFocused(editor) ? undefined : SKIP_DOM_SELECTION_TAG,
          }),
        insertMention: (mention) =>
          editor.update(() => {
            const node = new ComposerMentionNode(mention)
            const active = trigger.current
            const target = active ? $getNodeByKey(active.key) : null

            if (active && $isTextNode(target)) {
              const selection = $createRangeSelection()
              selection.anchor.set(active.key, active.start, "text")
              selection.focus.set(active.key, active.end, "text")
              $setSelection(selection)
            }

            const selection = $getSelection()
            const duplicate = $readValue().mentions.some(
              (entry) => entry.mention.key === mention.key
            )
            if (duplicate) {
              if (active && $isRangeSelection(selection)) selection.removeText()
              return
            }

            if ($isRangeSelection(selection)) {
              selection.insertNodes([node])
            } else {
              $getRoot().selectEnd().insertNodes([node])
            }

            const next = node.getNextSibling()
            if ($isTextNode(next) && next.getTextContent().startsWith(" ")) {
              next.select(1, 1)
            } else {
              const space = $createTextNode(" ")
              node.insertAfter(space)
              space.select(1, 1)
            }
          }),
        removeTrigger: () =>
          editor.update(() => {
            const active = trigger.current
            const target = active ? $getNodeByKey(active.key) : null
            if (!active || !$isTextNode(target)) return

            const selection = $createRangeSelection()
            selection.anchor.set(active.key, active.start, "text")
            selection.focus.set(active.key, active.end, "text")
            $setSelection(selection)
            selection.removeText()
          }),
      }
    },
    [editor]
  )

  React.useEffect(() => {
    let value: ComposerEditorValue = editor
      .getEditorState()
      .read(() => $readValue())

    const syncTrigger = (focused: boolean) => {
      const next = focused
        ? editor.getEditorState().read(() => $readTrigger())
        : null
      const previous = trigger.current
      trigger.current = next
      if (
        previous === next ||
        (previous !== null &&
          next !== null &&
          previous.character === next.character &&
          previous.query === next.query &&
          previous.key === next.key &&
          previous.start === next.start)
      ) {
        return
      }

      callbacks.current.onTriggerChange?.(
        next === null
          ? null
          : {
              character: next.character,
              query: next.query,
              getAnchorRect: () =>
                trigger.current === null
                  ? null
                  : triggerRect(editor, trigger.current),
            }
      )
    }

    const menuKey = (key: ComposerMenuKey, event: KeyboardEvent | null) => {
      if (trigger.current === null) return false
      if (
        event !== null &&
        (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey)
      ) {
        return false
      }
      if (!callbacks.current.onMenuKey?.(key)) return false
      event?.preventDefault()
      return true
    }

    syncTrigger(isFocused(editor))

    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) => {
        const next = editorState.read(() => $readValue())
        const changed =
          next.text !== value.text ||
          next.mentions.length !== value.mentions.length ||
          next.mentions.some((entry, index) => {
            const previous = value.mentions[index]!
            return (
              entry.start !== previous.start ||
              entry.end !== previous.end ||
              entry.mention !== previous.mention
            )
          })
        if (changed) {
          value = next
          callbacks.current.onChange?.(next)
        }
        syncTrigger(isFocused(editor))
      }),
      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          syncTrigger(true)
          return false
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        BLUR_COMMAND,
        () => {
          syncTrigger(false)
          return false
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ARROW_DOWN_COMMAND,
        (event) => menuKey("ArrowDown", event),
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ARROW_UP_COMMAND,
        (event) => menuKey("ArrowUp", event),
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ESCAPE_COMMAND,
        (event) => menuKey("Escape", event),
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (event) => !event.shiftKey && menuKey("Tab", event),
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (event) => {
          if (event !== null && (event.isComposing || event.keyCode === 229)) {
            return true
          }
          if (menuKey("Enter", event)) return true
          if (event?.shiftKey) return false

          event?.preventDefault()
          callbacks.current.onSubmit?.()
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        PASTE_COMMAND,
        (event) => {
          const onPasteFiles = callbacks.current.onPasteFiles
          if (!onPasteFiles || !("clipboardData" in event)) return false

          const files = Array.from(event.clipboardData?.files ?? [])
          if (files.length === 0) return false

          event.preventDefault()
          onPasteFiles(files)
          return true
        },
        COMMAND_PRIORITY_HIGH
      )
    )
  }, [editor, callbacks])

  return null
}

function ComposerEditor({
  ref,
  value,
  onChange,
  onTriggerChange,
  onMenuKey,
  onSubmit,
  onPasteFiles,
  placeholder,
  disabled = false,
  busy = false,
  autoFocus = false,
  id,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  "aria-expanded": ariaExpanded = false,
  "aria-controls": ariaControls,
  "aria-activedescendant": ariaActiveDescendant,
}: ComposerEditorProps) {
  const callbacks = React.useRef<ComposerEditorCallbacks>({})
  callbacks.current = {
    onChange,
    onTriggerChange,
    onMenuKey,
    onSubmit,
    onPasteFiles,
  }

  const [initialConfig] = React.useState(() => ({
    namespace: "ChefComposer",
    nodes: [ComposerMentionNode],
    editable: !disabled,
    editorState: value
      ? () => {
          $writeValue(value)
        }
      : undefined,
    onError: (error: Error) => {
      throw error
    },
  }))

  const placeholderProps:
    | { "aria-placeholder": string; placeholder: React.JSX.Element }
    | { "aria-placeholder"?: undefined; placeholder?: null } = placeholder
    ? {
        "aria-placeholder": placeholder,
        placeholder: (
          <div
            data-slot="composer-editor-placeholder"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-4 truncate text-base leading-relaxed text-muted-foreground/70 select-none md:text-sm"
          >
            {placeholder}
          </div>
        ),
      }
    : {}

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div
        data-slot="composer-editor"
        className={cn("relative w-full", className)}
      >
        <PlainTextPlugin
          contentEditable={
            <ScrollArea
              className="flex max-h-72 flex-col"
              viewportProps={{ tabIndex: -1 }}
            >
              <ContentEditable
                id={id}
                data-slot="composer-input"
                data-disabled={disabled || undefined}
                aria-busy={busy || undefined}
                role="combobox"
                aria-haspopup="listbox"
                aria-disabled={disabled || undefined}
                ariaAutoComplete="list"
                ariaLabel={ariaLabel}
                ariaLabelledBy={ariaLabelledBy}
                ariaDescribedBy={ariaDescribedBy}
                ariaInvalid={ariaInvalid}
                ariaExpanded={ariaExpanded}
                ariaControls={ariaControls}
                ariaActiveDescendant={ariaActiveDescendant}
                {...placeholderProps}
                className="block min-h-16 w-full bg-transparent px-4 pt-4 pb-2 text-base leading-relaxed wrap-break-word whitespace-pre-wrap text-card-foreground outline-none aria-disabled:cursor-not-allowed md:text-sm"
              />
            </ScrollArea>
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        {autoFocus ? <AutoFocusPlugin /> : null}
        <ComposerEditorBridge
          handle={ref}
          callbacks={callbacks}
          disabled={disabled || busy}
        />
      </div>
    </LexicalComposer>
  )
}

export { ComposerEditor }
export type {
  ComposerEditorHandle,
  ComposerEditorMention,
  ComposerEditorProps,
  ComposerEditorValue,
  ComposerMenuKey,
  ComposerTrigger,
}
