"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist"
import { IconCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCode"
import { IconH1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconH1"
import { IconH2 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconH2"
import { IconH3 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconH3"
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets"
import { IconNumberedList } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNumberedList"
import { IconOpenQuote1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconOpenQuote1"
import { IconParagraph } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconParagraph"
import { IconTable } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconTable"
import { $createCodeNode, CodeNode } from "@lexical/code"
import { AutoLinkNode, LinkNode } from "@lexical/link"
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  $isListNode,
  ListItemNode,
  ListNode,
} from "@lexical/list"
import {
  $convertFromMarkdownString,
  $convertSelectionToMarkdownString,
  $convertToMarkdownString,
  $generateNodesFromMarkdownString,
  CHECK_LIST,
  TRANSFORMERS,
  type Transformer,
} from "@lexical/markdown"
import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin"
import { CheckListPlugin } from "@lexical/react/LexicalCheckListPlugin"
import { LexicalComposer } from "@lexical/react/LexicalComposer"
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext"
import { ContentEditable } from "@lexical/react/LexicalContentEditable"
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary"
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin"
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin"
import { ListPlugin } from "@lexical/react/LexicalListPlugin"
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin"
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin"
import {
  LexicalTypeaheadMenuPlugin,
  MenuOption,
  useBasicTypeaheadTriggerMatch,
} from "@lexical/react/LexicalTypeaheadMenuPlugin"
import {
  $createHeadingNode,
  $createQuoteNode,
  HeadingNode,
  QuoteNode,
} from "@lexical/rich-text"
import { $setBlocksType } from "@lexical/selection"
import {
  INSERT_TABLE_COMMAND,
  TableCellNode,
  TableNode,
  TableRowNode,
} from "@lexical/table"
import {
  $createParagraphNode,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  type BaseSelection,
  type ElementNode,
  type LexicalEditor,
} from "lexical"
import { cn } from "cn"

import { ComposerMenu, ComposerMenuItem, ComposerSparkles } from "./composer"
import { BlockHandlePlugin } from "./markdown-document-blocks"
import {
  MarkdownTablePlugin,
  tableTheme,
  tableTransformer,
} from "./markdown-document-table"

const transformers: Transformer[] = [
  tableTransformer(() => transformers),
  CHECK_LIST,
  ...TRANSFORMERS,
]

const theme = {
  paragraph: "my-1.5",
  heading: {
    h1: "mt-6 mb-2 text-2xl font-semibold tracking-tight first:mt-0",
    h2: "mt-5 mb-2 text-xl font-semibold tracking-tight first:mt-0",
    h3: "mt-4 mb-1.5 text-base font-semibold first:mt-0",
    h4: "mt-3 mb-1 text-sm font-semibold first:mt-0",
    h5: "mt-3 mb-1 text-sm font-semibold first:mt-0",
    h6: "mt-3 mb-1 text-sm font-semibold text-muted-foreground first:mt-0",
  },
  quote: "my-2 border-s-2 border-border ps-3 text-muted-foreground",
  code: "my-2 block overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-sm whitespace-pre",
  link: "text-primary underline underline-offset-4",
  list: {
    ul: "my-1.5 list-disc ps-6",
    ol: "my-1.5 list-decimal ps-6",
    checklist: "my-1.5",
    listitem: "my-0.5",
    nested: { listitem: "list-none" },
    listitemUnchecked:
      "relative -ms-6 list-none ps-6 outline-none before:absolute before:start-0 before:top-1 before:size-4 before:cursor-pointer before:rounded before:border before:border-input before:content-['']",
    listitemChecked:
      "relative -ms-6 list-none ps-6 text-muted-foreground line-through outline-none before:absolute before:start-0 before:top-1 before:size-4 before:cursor-pointer before:rounded before:border before:border-primary before:bg-primary before:content-[''] after:pointer-events-none after:absolute after:start-1.5 after:top-1.5 after:h-2 after:w-1 after:rotate-45 after:border-e-2 after:border-b-2 after:border-primary-foreground after:content-['']",
  },
  text: {
    bold: "font-semibold",
    italic: "italic",
    strikethrough: "line-through",
    underline: "underline",
    highlight: "rounded-sm bg-chart-4/30",
    code: "rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]",
  },
  ...tableTheme,
}

class BlockOption extends MenuOption {
  constructor(
    readonly label: string,
    readonly keywords: ReadonlyArray<string>,
    readonly glyph: React.JSX.Element,
    readonly apply: (editor: LexicalEditor) => void
  ) {
    super(label)
  }
}

function setBlocks(create: () => ElementNode) {
  return (editor: LexicalEditor) =>
    editor.update(() => {
      const selection = $getSelection()

      if ($isRangeSelection(selection)) $setBlocksType(selection, create)
    })
}

const blockOptions = [
  new BlockOption(
    "Text",
    ["paragraph", "plain"],
    <IconParagraph />,
    setBlocks(() => $createParagraphNode())
  ),
  new BlockOption(
    "Heading 1",
    ["title", "h1"],
    <IconH1 />,
    setBlocks(() => $createHeadingNode("h1"))
  ),
  new BlockOption(
    "Heading 2",
    ["subtitle", "h2"],
    <IconH2 />,
    setBlocks(() => $createHeadingNode("h2"))
  ),
  new BlockOption(
    "Heading 3",
    ["h3"],
    <IconH3 />,
    setBlocks(() => $createHeadingNode("h3"))
  ),
  new BlockOption(
    "Bulleted list",
    ["ul", "unordered", "bullet"],
    <IconListBullets />,
    (editor) => editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined)
  ),
  new BlockOption(
    "Numbered list",
    ["ol", "ordered"],
    <IconNumberedList />,
    (editor) => editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined)
  ),
  new BlockOption(
    "To-do list",
    ["todo", "mission", "checkbox", "checklist"],
    <IconChecklist />,
    (editor) => editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined)
  ),
  new BlockOption(
    "Quote",
    ["blockquote"],
    <IconOpenQuote1 />,
    setBlocks(() => $createQuoteNode())
  ),
  new BlockOption(
    "Code block",
    ["code", "snippet"],
    <IconCode />,
    setBlocks(() => $createCodeNode())
  ),
]

const insertOptions = [
  ...blockOptions,
  new BlockOption("Table", ["grid", "columns", "rows"], <IconTable />, (editor) =>
    editor.dispatchCommand(INSERT_TABLE_COMMAND, {
      rows: "3",
      columns: "3",
      includeHeaders: { rows: true, columns: false },
    })
  ),
]

function BlockMenuPlugin() {
  const [editor] = useLexicalComposerContext()
  const [query, setQuery] = React.useState<string | null>(null)
  const triggerFn = useBasicTypeaheadTriggerMatch("/", {
    minLength: 0,
    allowWhitespace: false,
  })

  const options = React.useMemo(() => {
    const needle = query?.toLocaleLowerCase() ?? ""

    return insertOptions.filter(
      (option) =>
        option.label.toLocaleLowerCase().includes(needle) ||
        option.keywords.some((keyword) => keyword.includes(needle))
    )
  }, [query])

  return (
    <LexicalTypeaheadMenuPlugin<BlockOption>
      triggerFn={triggerFn}
      onQueryChange={setQuery}
      options={options}
      onSelectOption={(option, textNode, closeMenu) => {
        editor.update(() => textNode?.remove())
        option.apply(editor)
        closeMenu()
      }}
      menuRenderFn={(
        anchor,
        { selectedIndex, selectOptionAndCleanUp, setHighlightedIndex }
      ) => {
        if (!anchor.current || options.length === 0) return null

        return (
          <BlockMenu
            anchor={anchor.current}
            options={options}
            selectedIndex={selectedIndex}
            onSelect={selectOptionAndCleanUp}
            onHighlight={setHighlightedIndex}
          />
        )
      }}
    />
  )
}

function BlockMenu({
  anchor,
  options,
  selectedIndex,
  onSelect,
  onHighlight,
}: {
  anchor: HTMLElement
  options: ReadonlyArray<BlockOption>
  selectedIndex: number | null
  onSelect(option: BlockOption): void
  onHighlight(index: number): void
}) {
  return createPortal(
    <div
      data-slot="markdown-document-menu"
      className="absolute top-full start-0 z-50 mt-1 w-60 overflow-hidden rounded-xl bg-popover text-popover-foreground shadow-lg ring-1 ring-foreground/10"
    >
      <ComposerMenu aria-label="Blocks">
        {options.map((option, index) => (
          <ComposerMenuItem
            key={option.key}
            id={`typeahead-item-${index}`}
            active={selectedIndex === index}
            icon={option.glyph}
            label={option.label}
            onClick={() => onSelect(option)}
            onMouseEnter={() => onHighlight(index)}
          />
        ))}
      </ComposerMenu>
    </div>,
    anchor
  )
}

type MarkdownDocumentHandle = {
  focus(position?: "end"): void
  setMarkdown(markdown: string): void
  /** Remembers and highlights the current selection, returning it as markdown, or null when nothing is selected. */
  markSelection(): string | null
  /** Replaces the selection remembered by `markSelection` with the given markdown. */
  replaceMarkedSelection(markdown: string): void
  releaseSelection(): void
}

const markedHighlight = "chef-marked-selection"

function highlights() {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return null

  // SAFETY: HighlightRegistry is a maplike registry; some TS DOM libs omit its Map methods.
  return CSS.highlights as unknown as Map<string, Highlight>
}

function highlightDomSelection() {
  const selection = window.getSelection()

  if (!selection || selection.rangeCount === 0) return
  highlights()?.set(markedHighlight, new Highlight(selection.getRangeAt(0).cloneRange()))
}

function clearHighlight() {
  highlights()?.delete(markedHighlight)
}

function DocumentBridge({
  handle,
  onChange,
  onMarkedChange,
  readOnly,
}: {
  handle: React.Ref<MarkdownDocumentHandle> | undefined
  onChange: React.RefObject<((markdown: string) => void) | undefined>
  onMarkedChange(marked: boolean): void
  readOnly: boolean
}) {
  const [editor] = useLexicalComposerContext()
  const marked = React.useRef<BaseSelection | null>(null)

  const setMarked = React.useCallback(
    (selection: BaseSelection | null) => {
      marked.current = selection

      if (selection === null) clearHighlight()
      onMarkedChange(selection !== null)
    },
    [onMarkedChange]
  )

  React.useEffect(() => clearHighlight, [])

  React.useEffect(() => {
    editor.setEditable(!readOnly)
  }, [editor, readOnly])

  React.useEffect(
    () =>
      editor.registerNodeTransform(ListItemNode, (item) => {
        const list = item.getParent()

        if (
          $isListNode(list) &&
          list.getListType() === "check" &&
          item.getChecked() === undefined
        )
          item.setChecked(false)
      }),
    [editor]
  )

  React.useEffect(
    () =>
      editor.registerUpdateListener(
        ({ dirtyElements, dirtyLeaves, editorState }) => {
          if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return

          onChange.current?.(
            editorState.read(() => $convertToMarkdownString(transformers))
          )
        }
      ),
    [editor, onChange]
  )

  React.useImperativeHandle(
    handle,
    () => ({
      focus: (position) => {
        if (position === "end") editor.update(() => $getRoot().selectEnd())
        editor.focus()
      },
      setMarkdown: (markdown) => {
        setMarked(null)
        editor.update(() => {
          $convertFromMarkdownString(markdown, transformers)
        })
      },
      markSelection: () => {
        const markdown = editor.getEditorState().read(() => {
          const selection = $getSelection()

          if (!$isRangeSelection(selection) || selection.isCollapsed())
            return null

          marked.current = selection.clone()

          return $convertSelectionToMarkdownString(transformers, selection)
        })

        if (markdown === null) setMarked(null)
        else {
          setMarked(marked.current)
          highlightDomSelection()
        }

        return markdown
      },
      replaceMarkedSelection: (markdown) => {
        const range = marked.current

        if (!range) return
        setMarked(null)
        editor.update(() => {
          const selection = range.clone()
          $setSelection(selection)
          selection.insertNodes(
            $generateNodesFromMarkdownString(markdown, transformers)
          )
        })
      },
      releaseSelection: () => setMarked(null),
    }),
    [editor, setMarked]
  )

  return null
}

type MarkdownDocumentProps = {
  ref?: React.Ref<MarkdownDocumentHandle>
  defaultValue?: string
  onChange?: (markdown: string) => void
  placeholder?: string
  readOnly?: boolean
  /** AI work on the document: `working` locks it with the rephrase glow, `landed` plays the reveal once. */
  assist?: "idle" | "working" | "landed"
  /** Adds Ask AI to the block menu; the block is selected before it is called. */
  onAsk?: () => void
  askShortcut?: string
  autoFocus?: boolean
  id?: string
  className?: string
  "aria-label"?: string
  "aria-labelledby"?: string
  "aria-describedby"?: string
}

function MarkdownDocument({
  ref,
  defaultValue,
  onChange,
  placeholder,
  readOnly = false,
  assist = "idle",
  onAsk,
  askShortcut,
  autoFocus = false,
  id,
  className,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
}: MarkdownDocumentProps) {
  const onChangeRef = React.useRef(onChange)
  const [hasMarked, setHasMarked] = React.useState(false)
  const [anchor, setAnchor] = React.useState<HTMLDivElement | null>(null)
  const locked = readOnly || assist === "working"

  React.useLayoutEffect(() => {
    onChangeRef.current = onChange
  })

  const [initialConfig] = React.useState(() => ({
    namespace: "ChefMarkdownDocument",
    theme,
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      LinkNode,
      AutoLinkNode,
      TableNode,
      TableRowNode,
      TableCellNode,
    ],
    editable: !readOnly,
    editorState: defaultValue
      ? () => {
          $convertFromMarkdownString(defaultValue, transformers)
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
            aria-hidden="true"
            data-slot="markdown-document-placeholder"
            className="pointer-events-none absolute start-12 end-0 top-0 my-1.5 text-base leading-relaxed text-muted-foreground/60 select-none"
          >
            {placeholder}
          </div>
        ),
      }
    : {}

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <div
        data-slot="markdown-document"
        data-assist={assist === "idle" ? undefined : assist}
        data-assist-scope={hasMarked ? "selection" : "document"}
        className={cn("relative -m-4 rounded-2xl p-4", className)}
      >
        <div ref={setAnchor} className="relative -ms-12 ps-12">
          <RichTextPlugin
            contentEditable={
              <ContentEditable
                id={id}
                data-slot="markdown-document-input"
                ariaLabel={ariaLabel}
                ariaLabelledBy={ariaLabelledBy}
                ariaDescribedBy={ariaDescribedBy}
                ariaMultiline
                aria-busy={assist === "working" || undefined}
                {...placeholderProps}
                className="min-h-40 text-base leading-relaxed wrap-break-word text-foreground outline-none"
              />
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
          <MarkdownTablePlugin anchor={anchor} />
        </div>
        {anchor && !locked && (
          <BlockHandlePlugin
            anchor={anchor}
            options={blockOptions}
            onAsk={onAsk}
            askShortcut={askShortcut}
          />
        )}
        <HistoryPlugin />
        <ListPlugin />
        <CheckListPlugin />
        <LinkPlugin />
        <MarkdownShortcutPlugin transformers={transformers} />
        {!locked && <BlockMenuPlugin />}
        {autoFocus ? <AutoFocusPlugin /> : null}
        <DocumentBridge
          handle={ref}
          onChange={onChangeRef}
          onMarkedChange={setHasMarked}
          readOnly={locked}
        />
        <ComposerSparkles
          state={
            assist === "working"
              ? "active"
              : assist === "landed"
                ? "done"
                : "idle"
          }
        />
      </div>
    </LexicalComposer>
  )
}

export { MarkdownDocument, type MarkdownDocumentHandle }
