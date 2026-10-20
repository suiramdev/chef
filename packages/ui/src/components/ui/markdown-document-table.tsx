"use client"

import * as React from "react"
import { IconChevronDownSmall } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChevronDownSmall"
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  isTableRowDivider,
  type ElementTransformer,
  type Transformer,
} from "@lexical/markdown"
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext"
import { TablePlugin } from "@lexical/react/LexicalTablePlugin"
import {
  $createTableCellNode,
  $createTableNode,
  $createTableRowNode,
  $deleteTableColumnAtSelection,
  $deleteTableRowAtSelection,
  $findCellNode,
  $insertTableColumnAtSelection,
  $insertTableRowAtSelection,
  $isTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $isTableSelection,
  TableCellHeaderStates,
  TableCellNode,
  TableNode,
  TableRowNode,
} from "@lexical/table"
import { mergeRegister } from "@lexical/utils"
import {
  $createParagraphNode,
  $getNodeByKey,
  $getSelection,
  $isElementNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  RootNode,
  type LexicalNode,
  type NodeKey,
} from "lexical"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu"

const tableRow = /^\|(.+)\|\s*$/
const cellSeparator = /(?<!\\)\|/
const lineBreak = /<br\s*\/?>/gi

const tableTheme = {
  tableScrollableWrapper: "my-3 overflow-x-auto",
  table: "w-full border-collapse text-sm",
  tableRow: "",
  tableCell:
    "relative min-w-24 border border-border px-2.5 py-1.5 text-start align-top [&_p]:my-0",
  tableCellHeader: "bg-muted/60 font-semibold",
  tableCellSelected: "bg-primary/15 caret-transparent",
  tableSelection: "[&_*::selection]:bg-transparent",
}

/** GFM tables. `transformers` returns the full list so cells can hold inline markdown. */
function tableTransformer(transformers: () => Transformer[]): ElementTransformer {
  function $cell(markdown: string) {
    const cell = $createTableCellNode(TableCellHeaderStates.NO_STATUS)

    $convertFromMarkdownString(
      markdown.trim().replaceAll("\\|", "|").replace(lineBreak, "\n"),
      transformers(),
      cell
    )

    return cell
  }

  function $cells(line: string) {
    const match = line.match(tableRow)

    return match?.[1] ? match[1].split(cellSeparator).map($cell) : null
  }

  return {
    dependencies: [TableNode, TableRowNode, TableCellNode],
    export: (node) => {
      if (!$isTableNode(node)) return null

      const rows = node.getChildren().filter($isTableRowNode)
      const lines = rows.map(
        (row) =>
          `| ${row
            .getChildren()
            .filter($isTableCellNode)
            .map((cell) =>
              $convertToMarkdownString(transformers(), cell)
                .trim()
                .replace(/\n+/g, "<br>")
                .replaceAll("|", "\\|")
            )
            .join(" | ")} |`
      )
      const columns = rows[0]?.getChildrenSize() ?? 0

      lines.splice(1, 0, `| ${Array(columns).fill("---").join(" | ")} |`)

      return lines.join("\n")
    },
    regExp: tableRow,
    replace: (parent, _children, [line = ""], isImport) => {
      if (isTableRowDivider(line)) {
        if (isImport) parent.remove()

        return
      }

      const first = $cells(line)

      if (!first) return false

      const rows = [first]
      let sibling = parent.getPreviousSibling()

      while (
        $isParagraphNode(sibling) &&
        sibling.getChildrenSize() === 1 &&
        $isTextNode(sibling.getFirstChild())
      ) {
        const cells = $cells(sibling.getTextContent())

        if (!cells) break
        rows.unshift(cells)

        const previous: LexicalNode | null = sibling.getPreviousSibling()
        sibling.remove()
        sibling = previous
      }

      const columns = Math.max(...rows.map((cells) => cells.length))
      const previous = parent.getPreviousSibling()
      const extend =
        $isTableNode(previous) &&
        previous.getFirstChildOrThrow<TableRowNode>().getChildrenSize() ===
          columns
      const table = extend ? previous : $createTableNode()

      for (const cells of rows) {
        const row = $createTableRowNode()

        while (cells.length < columns) cells.push($cell(""))
        table.append(row.append(...cells))
      }

      if (extend) parent.remove()
      else parent.replace(table)

      if (!isImport) table.getLastDescendant()?.selectEnd()
    },
    type: "element",
  }
}

/** Keeps the first row as the header row, which is the only shape markdown can express. */
function $normalizeTable(table: TableNode) {
  table.getChildren().forEach((row, index) => {
    if (!$isTableRowNode(row)) return

    const state =
      index === 0 ? TableCellHeaderStates.ROW : TableCellHeaderStates.NO_STATUS

    for (const cell of row.getChildren())
      if ($isTableCellNode(cell) && cell.getHeaderStyles() !== state)
        cell.setHeaderStyles(state, TableCellHeaderStates.BOTH)
  })
}

const cellActions = [
  { label: "Insert row above", run: () => $insertTableRowAtSelection(false) },
  { label: "Insert row below", run: () => $insertTableRowAtSelection(true) },
  {
    label: "Insert column left",
    run: () => $insertTableColumnAtSelection(false),
  },
  {
    label: "Insert column right",
    run: () => $insertTableColumnAtSelection(true),
  },
] as const

function TableCellMenu({ anchor }: { anchor: HTMLElement }) {
  const [editor] = useLexicalComposerContext()
  const [cell, setCell] = React.useState<{
    key: NodeKey
    top: number
    left: number
  } | null>(null)
  const [open, setOpen] = React.useState(false)
  const opened = React.useRef(false)

  React.useEffect(() => {
    function locate() {
      if (opened.current) return

      const key = editor.read(() => {
        const selection = $getSelection()
        const node = $isRangeSelection(selection)
          ? $findCellNode(selection.anchor.getNode())
          : $isTableSelection(selection)
            ? $findCellNode(selection.focus.getNode())
            : null

        return node?.getKey() ?? null
      })
      const element = key ? editor.getElementByKey(key) : null

      if (!key || !element || !editor.isEditable()) return setCell(null)

      const box = element.getBoundingClientRect()
      const frame = anchor.getBoundingClientRect()

      setCell({
        key,
        top: box.top - frame.top + 6,
        left: box.right - frame.left - 26,
      })
    }

    return mergeRegister(
      editor.registerUpdateListener(locate),
      editor.registerEditableListener(locate)
    )
  }, [anchor, editor])

  if (!cell) return null

  const { key } = cell

  function changeOpen(next: boolean) {
    opened.current = next
    setOpen(next)

    if (!next) editor.focus()
  }

  function run(action: () => LexicalNode | null | void) {
    editor.update(() => {
      const node = $getNodeByKey(key)

      if (!$isTableCellNode(node)) return
      node.selectStart()

      const inserted = action()

      if (inserted && $isElementNode(inserted)) inserted.selectStart()
    })
  }

  return (
    <DropdownMenu open={open} onOpenChange={changeOpen}>
      <DropdownMenuTrigger
        data-slot="markdown-document-table-menu"
        aria-label="Table actions"
        style={{ top: cell.top, left: cell.left }}
        className="absolute z-10 flex size-5 items-center justify-center rounded-md bg-background text-muted-foreground shadow-xs ring-1 ring-border outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:text-foreground [&_svg]:size-4"
      >
        <IconChevronDownSmall aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-48"
        finalFocus={false}
      >
        {cellActions.map((action) => (
          <DropdownMenuItem
            key={action.label}
            onClick={() => run(action.run)}
          >
            {action.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => run($deleteTableRowAtSelection)}
        >
          Delete row
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => run($deleteTableColumnAtSelection)}
        >
          Delete column
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() =>
            run(() => {
              const table = $getNodeByKey(key)?.getParent()?.getParent()

              if (!$isTableNode(table)) return
              const paragraph = $createParagraphNode()
              table.replace(paragraph)
              paragraph.select()
            })
          }
        >
          Delete table
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function MarkdownTablePlugin({ anchor }: { anchor: HTMLElement | null }) {
  const [editor] = useLexicalComposerContext()

  React.useEffect(
    () =>
      mergeRegister(
        editor.registerNodeTransform(TableNode, $normalizeTable),
        editor.registerNodeTransform(RootNode, (root) => {
          if ($isTableNode(root.getLastChild()))
            root.append($createParagraphNode())
        })
      ),
    [editor]
  )

  return (
    <>
      <TablePlugin
        hasCellMerge={false}
        hasCellBackgroundColor={false}
        hasHorizontalScroll
      />
      {anchor && <TableCellMenu anchor={anchor} />}
    </>
  )
}

export { MarkdownTablePlugin, tableTheme, tableTransformer }
