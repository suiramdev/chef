"use client"

import * as React from "react"
import {
  BOLD_STAR,
  INLINE_CODE,
  registerMarkdownShortcuts,
} from "@lexical/markdown"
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
  BEFORE_INPUT_COMMAND,
  BLUR_COMMAND,
  COMMAND_PRIORITY_HIGH,
  DecoratorNode,
  FOCUS_COMMAND,
  FORMAT_TEXT_COMMAND,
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
  type TextNode,
} from "lexical"
import { cn } from "../fluid/lib/utils"

import {
  ComposerMention,
  ComposerMentionIcon,
  ComposerMentionOpen,
  type ComposerMentionData,
  type ComposerMentionIconRenderer,
  type ComposerMentionOpener,
} from "./composer"
import { Kbd } from "./kbd"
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
  character: "@" | "/" | "#" | "!"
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
  /** Writes spoken words where the cursor is. The words that can still change are muted. */
  dictate(): ComposerDictation
}

interface ComposerDictation {
  write(text: string, changing: string): void
  finish(text: string): void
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
        animateIn
      />
    )
  }
}

function $isComposerMentionNode(
  node: LexicalNode | null | undefined
): node is ComposerMentionNode {
  return node instanceof ComposerMentionNode
}

const markdownShortcuts = [BOLD_STAR, INLINE_CODE]

const theme = {
  text: {
    bold: "font-semibold",
    code: "rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]",
  },
}

// Same fence rules as CommonMark code spans, so `$appendText` reads it back.
function inlineCode(text: string) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const fence = "`".repeat(longest + 1)
  const padded =
    text.includes("`") || (/^\s/.test(text) && /\s$/.test(text))
      ? ` ${text} `
      : text
  return fence + padded + fence
}

function bold(markdown: string) {
  const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(markdown)!
  return core ? `${lead}**${core}**${trail}` : markdown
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

      let boldRun = ""
      const closeBold = () => {
        text += bold(boldRun)
        boldRun = ""
      }

      for (const child of block.getChildren()) {
        if ($isTextNode(child) && child.isSimpleText()) {
          const content = child.getTextContent()
          const markdown = child.hasFormat("code") ? inlineCode(content) : content
          if (child.hasFormat("bold")) {
            boldRun += markdown
            continue
          }
          closeBold()
          text += markdown
          continue
        }

        closeBold()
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
      closeBold()
    })

  return { text, mentions }
}

const inlineMarkdown =
  /(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)|\*\*(?=\S)(.+?)(?<=\S)\*\*/g

function $parseInline(line: string, format: "bold" | null = null) {
  const nodes: TextNode[] = []
  const append = (text: string, ...formats: Array<"bold" | "code" | null>) => {
    if (text.length === 0) return
    const node = $createTextNode(text)
    for (const entry of formats) if (entry) node.toggleFormat(entry)
    nodes.push(node)
  }

  let cursor = 0
  for (const match of line.matchAll(inlineMarkdown)) {
    append(line.slice(cursor, match.index), format)
    const [source, , code, strong] = match
    if (code !== undefined) {
      const stripped =
        code.length > 2 && /^ [\s\S]* $/.test(code) && code.trim() !== ""
          ? code.slice(1, -1)
          : code
      append(stripped, format, "code")
    } else if (format === null) {
      nodes.push(...$parseInline(strong!, "bold"))
    } else {
      append(source, format)
    }
    cursor = match.index + source.length
  }
  append(line.slice(cursor), format)
  return nodes
}

function $parseText(text: string): LexicalNode[] {
  const nodes: LexicalNode[] = []
  let fence: string | null = null

  text.split("\n").forEach((line, index) => {
    if (index > 0) nodes.push($createLineBreakNode())
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    const literal = fence !== null || marker !== null
    if (fence === null) {
      fence = marker?.[1] ?? null
    } else if (marker?.[1]!.startsWith(fence) && marker[2]!.trim() === "") {
      fence = null
    }
    if (line.length === 0) return
    if (literal) {
      nodes.push($createTextNode(line))
    } else {
      nodes.push(...$parseInline(line))
    }
  })

  return nodes
}

function $appendText(paragraph: ParagraphNode, text: string) {
  paragraph.append(...$parseText(text))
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

// `select()` reuses the live selection, so its `code`/`bold` toggle would
// otherwise survive the rewrite and format the next typed character.
function $selectEndPlain(paragraph: ParagraphNode) {
  const selection = paragraph.selectEnd()
  selection.setFormat(0)
  selection.setStyle("")
}

function $dictatedNode(key: NodeKey | null): TextNode | null {
  const node = key === null ? null : $getNodeByKey(key)
  return $isTextNode(node) && node.isAttached() ? node : null
}

function createDictation(editor: LexicalEditor): ComposerDictation {
  let settledKey: NodeKey | null = null
  let changingKey: NodeKey | null = null
  let lead = ""
  let trail = ""

  const $insert = () => {
    const settled = $createTextNode("").toggleUnmergeable()
    const changing = $createTextNode("").toggleUnmergeable()
    changing.setStyle("color: var(--muted-foreground)")
    const current = $getSelection()
    const selection = $isRangeSelection(current) ? current : $getRoot().selectEnd()
    selection.insertNodes([settled, changing])
    const before = settled.getPreviousSibling()
    const after = changing.getNextSibling()
    lead =
      !before || $isLineBreakNode(before) || /[\s([{"“«]$/.test(before.getTextContent()) ? "" : " "
    trail = !after || $isLineBreakNode(after) || /^[\s\p{P}]/u.test(after.getTextContent()) ? "" : " "
    settledKey = settled.getKey()
    changingKey = changing.getKey()
    return { settled, changing }
  }

  const write = (text: string, changing: string) =>
    editor.update(
      () => {
        if (text === "" && changing === "" && settledKey === null) return
        const settled = $dictatedNode(settledKey)
        const pending = $dictatedNode(changingKey)
        const nodes = settled && pending ? { settled, changing: pending } : $insert()
        const spoken = [text, changing].filter(Boolean).join(" ")
        nodes.settled.setTextContent(
          spoken && lead + text + (text && changing ? " " : "")
        )
        nodes.changing.setTextContent(spoken && changing + trail)
        nodes.changing.selectEnd()
      },
      { tag: isFocused(editor) ? undefined : SKIP_DOM_SELECTION_TAG }
    )

  return {
    write,
    finish: (text) => {
      write(text, "")
      editor.update(
        () => {
          const settled = $dictatedNode(settledKey)
          const pending = $dictatedNode(changingKey)
          if (settled === null) return
          const plain = $createTextNode(settled.getTextContent() + (pending?.getTextContent() ?? ""))
          pending?.remove()
          settled.replace(plain)
          plain.selectEnd()
        },
        { tag: isFocused(editor) ? undefined : SKIP_DOM_SELECTION_TAG }
      )
    },
  }
}

type ActiveTrigger = {
  character: "@" | "/" | "#" | "!"
  query: string
  key: NodeKey
  start: number
  end: number
}

const mentionTrigger = /(?:^|[\s\p{P}])@([^\s@]*)$/u
const skillTrigger = /(?:^|\s)\/([^\s/]*)$/u
const issueTrigger = /(?:^|\s)#(?!#)(\S*)$/u
const forgeItemTrigger = /(?:^|\s)!([^\s!]*)$/u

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
    ["#", issueTrigger],
    ["!", forgeItemTrigger],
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

function isOnMention(event: KeyboardEvent | null) {
  return (
    event?.target instanceof Element &&
    event.target.closest('[data-slot="composer-mention"]') !== null
  )
}

type ComposerEditorProps = {
  ref?: React.Ref<ComposerEditorHandle>
  value?: ComposerEditorValue
  onChange?: (value: ComposerEditorValue) => void
  onTriggerChange?: (trigger: ComposerTrigger) => void
  onMenuKey?: (key: ComposerMenuKey) => boolean
  /** Without it, Enter writes a new line. */
  onSubmit?: () => void
  onPasteFiles?: (files: File[]) => void
  placeholder?: string
  /** Replaces the placeholder while the editor is empty; Tab writes it in. */
  suggestion?: string
  /** The key shown next to the suggestion. With `Space`, a single typed space writes it in too. */
  suggestionKey?: "Tab" | "Space"
  renderMentionIcon?: ComposerMentionIconRenderer
  /** Returns what a click on the mention does; without it the mention is not interactive. */
  mentionOpener?: ComposerMentionOpener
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
  | "onChange"
  | "onTriggerChange"
  | "onMenuKey"
  | "onSubmit"
  | "onPasteFiles"
  | "suggestion"
  | "suggestionKey"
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

  React.useLayoutEffect(() => {
    editor.setEditable(!disabled)
  }, [editor, disabled])

  React.useImperativeHandle(
    handle,
    () => {
      return {
        focus: () =>
          editor.focus(() =>
            editor.getRootElement()?.focus({ preventScroll: true })
          ),
        clear: () =>
          editor.update(
            () => $selectEndPlain($writeValue({ text: "", mentions: [] })),
            { tag: isFocused(editor) ? undefined : SKIP_DOM_SELECTION_TAG }
          ),
        setValue: (value) =>
          editor.update(() => $selectEndPlain($writeValue(value)), {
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
        dictate: () => createDictation(editor),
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

    const acceptSuggestion = (event: KeyboardEvent | InputEvent) => {
      const { suggestion } = callbacks.current
      if (!suggestion || value.text !== "" || event.isComposing) return false
      event.preventDefault()
      $selectEndPlain($writeValue({ text: suggestion, mentions: [] }))
      return true
    }

    syncTrigger(isFocused(editor))

    return mergeRegister(
      registerMarkdownShortcuts(editor, markdownShortcuts),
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
        (event) =>
          !event.shiftKey &&
          (menuKey("Tab", event) ||
            (!event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              acceptSuggestion(event))),
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        BEFORE_INPUT_COMMAND,
        (event) =>
          callbacks.current.suggestionKey === "Space" &&
          event.inputType === "insertText" &&
          event.data === " " &&
          acceptSuggestion(event),
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (event) => {
          if (event !== null && (event.isComposing || event.keyCode === 229)) {
            return true
          }
          if (isOnMention(event)) return true
          if (menuKey("Enter", event)) return true
          const { onSubmit } = callbacks.current
          if (event?.shiftKey || !onSubmit) return false

          event?.preventDefault()
          onSubmit()
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        PASTE_COMMAND,
        (event) => {
          if (!("clipboardData" in event)) return false

          const onPasteFiles = callbacks.current.onPasteFiles
          const files = Array.from(event.clipboardData?.files ?? [])
          if (onPasteFiles && files.length > 0) {
            event.preventDefault()
            onPasteFiles(files)
            return true
          }

          const text = event.clipboardData?.getData("text/plain") ?? ""
          const selection = $getSelection()
          if (text.search(inlineMarkdown) < 0 || !$isRangeSelection(selection)) {
            return false
          }

          event.preventDefault()
          selection.insertNodes($parseText(text.replace(/\r\n?/g, "\n")))
          return true
        },
        COMMAND_PRIORITY_HIGH
      ),
      editor.registerCommand(
        FORMAT_TEXT_COMMAND,
        (format) => {
          const selection = $getSelection()
          if (format !== "bold" || !$isRangeSelection(selection)) return false

          selection.formatText(format)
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
  suggestion,
  suggestionKey = "Tab",
  renderMentionIcon,
  mentionOpener,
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
    suggestion,
    suggestionKey,
  }

  const hint = suggestion || placeholder

  const [initialConfig] = React.useState(() => ({
    namespace: "ChefComposer",
    nodes: [ComposerMentionNode],
    theme,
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
    | { "aria-placeholder"?: undefined; placeholder?: null } = hint
    ? {
        "aria-placeholder": hint,
        placeholder: (
          <div
            data-slot="composer-editor-placeholder"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-3.5 flex items-center gap-2 text-base leading-relaxed text-muted-foreground/70 select-none md:text-sm"
          >
            <span className="min-w-0 truncate">{hint}</span>
            {suggestion ? <Kbd>{suggestionKey}</Kbd> : null}
          </div>
        ),
      }
    : {}

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <ComposerMentionOpen.Provider value={mentionOpener ?? null}>
        <ComposerMentionIcon.Provider value={renderMentionIcon ?? null}>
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
                    className="block min-h-12 w-full bg-transparent px-4 pt-3.5 pb-1.5 text-base leading-relaxed wrap-break-word whitespace-pre-wrap text-card-foreground outline-none aria-disabled:cursor-not-allowed md:text-sm"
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
        </ComposerMentionIcon.Provider>
      </ComposerMentionOpen.Provider>
    </LexicalComposer>
  )
}

export { ComposerEditor }
export type {
  ComposerDictation,
  ComposerEditorHandle,
  ComposerEditorMention,
  ComposerEditorProps,
  ComposerEditorValue,
  ComposerMenuKey,
  ComposerTrigger,
}
