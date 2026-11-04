import { IconBold } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconBold";
import { IconChainLink1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChainLink1";
import { IconChecklist } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconChecklist";
import { IconCode } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconCode";
import { IconH1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconH1";
import { IconItalic } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconItalic";
import { IconListBullets } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconListBullets";
import { IconNumberedList } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconNumberedList";
import { IconOpenQuote1 } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconOpenQuote1";
import { Button } from "@chef/ui/components/button";
import { ScrollArea } from "@chef/ui/components/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@chef/ui/components/tabs";
import { Textarea } from "@chef/ui/components/textarea";
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { ResponseMarkdown } from "../../../shared/ui/markdown";

type Edit = { text: string; start: number; end: number; select: [number, number] };

type Format = {
  label: string;
  key?: string;
  Icon: typeof IconBold;
  apply(value: string, start: number, end: number): Edit;
};

function wrap(before: string, after = before) {
  return (value: string, start: number, end: number): Edit => {
    const selected = value.slice(start, end);

    return {
      text: `${before}${selected}${after}`,
      start,
      end,
      select: [before.length, before.length + selected.length],
    };
  };
}

function prefixLines(prefix: (index: number) => string) {
  return (value: string, start: number, end: number): Edit => {
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = value.indexOf("\n", end) === -1 ? value.length : value.indexOf("\n", end);
    const text = value
      .slice(lineStart, lineEnd)
      .split("\n")
      .map((line, index) => `${prefix(index)}${line}`)
      .join("\n");

    return { text, start: lineStart, end: lineEnd, select: [text.length, text.length] };
  };
}

const formats: ReadonlyArray<Format> = [
  { label: "Heading", Icon: IconH1, apply: prefixLines(() => "### ") },
  { label: "Bold", key: "b", Icon: IconBold, apply: wrap("**") },
  { label: "Italic", key: "i", Icon: IconItalic, apply: wrap("_") },
  { label: "Quote", Icon: IconOpenQuote1, apply: prefixLines(() => "> ") },
  {
    label: "Code",
    key: "e",
    Icon: IconCode,
    apply: (value, start, end) =>
      value.slice(start, end).includes("\n")
        ? wrap("```\n", "\n```")(value, start, end)
        : wrap("`")(value, start, end),
  },
  {
    label: "Link",
    key: "k",
    Icon: IconChainLink1,
    apply: (value, start, end) => {
      const label = value.slice(start, end) || "text";
      const text = `[${label}](url)`;

      return { text, start, end, select: [label.length + 3, label.length + 6] };
    },
  },
  { label: "Bulleted list", Icon: IconListBullets, apply: prefixLines(() => "- ") },
  {
    label: "Numbered list",
    Icon: IconNumberedList,
    apply: prefixLines((index) => `${index + 1}. `),
  },
  { label: "Mission list", Icon: IconChecklist, apply: prefixLines(() => "- [ ] ") },
];

const shortcut = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl+";

function applyFormat(field: HTMLTextAreaElement, format: Format) {
  const edit = format.apply(field.value, field.selectionStart, field.selectionEnd);

  field.focus();
  field.setSelectionRange(edit.start, edit.end);

  // SAFETY: insertText keeps the native undo stack, which setRangeText would drop; it fires `input` for React.
  if (!document.execCommand("insertText", false, edit.text)) {
    field.setRangeText(edit.text, edit.start, edit.end, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }

  field.setSelectionRange(edit.start + edit.select[0], edit.start + edit.select[1]);
}

export function MarkdownEditor({
  id,
  value,
  disabled,
  invalid,
  describedBy,
  fieldRef,
  onChange,
}: {
  id: string;
  value: string;
  disabled: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  fieldRef: RefObject<HTMLTextAreaElement | null>;
  onChange(value: string): void;
}) {
  const [mode, setMode] = useState<"write" | "preview">("write");
  const [focused, setFocused] = useState(0);
  const toolbar = useRef<HTMLDivElement>(null);

  function format(item: Format) {
    if (fieldRef.current) applyFormat(fieldRef.current, item);
  }

  function shortcutKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
    const item = formats.find((entry) => entry.key === event.key.toLowerCase());

    if (!item) return;
    event.preventDefault();
    format(item);
  }

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];

    if (!step && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? formats.length - 1
          : (focused + (step ?? 0) + formats.length) % formats.length;

    setFocused(next);
    toolbar.current?.querySelectorAll("button")[next]?.focus();
  }

  return (
    <Tabs value={mode} onValueChange={(next: "write" | "preview") => setMode(next)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList variant="line" aria-label="Description editor">
          <TabsTrigger value="write">Write</TabsTrigger>
          <TabsTrigger value="preview">Preview</TabsTrigger>
        </TabsList>
        {mode === "write" && (
          <div
            ref={toolbar}
            role="toolbar"
            aria-label="Formatting"
            aria-controls={id}
            className="flex flex-wrap items-center"
            onKeyDown={moveFocus}
          >
            {formats.map((item, index) => {
              const name = item.key
                ? `${item.label} (${shortcut}${item.key.toUpperCase()})`
                : item.label;

              return (
                <Button
                  key={item.label}
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={name}
                  title={name}
                  tabIndex={index === focused ? 0 : -1}
                  disabled={disabled}
                  onFocus={() => setFocused(index)}
                  onClick={() => format(item)}
                >
                  <item.Icon aria-hidden="true" />
                </Button>
              );
            })}
          </div>
        )}
      </div>
      <TabsContent value="write" keepMounted>
        <Textarea
          id={id}
          ref={fieldRef}
          value={value}
          disabled={disabled}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          placeholder="Add a description. Markdown is supported."
          className="max-h-96 min-h-40"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={shortcutKey}
        />
      </TabsContent>
      <TabsContent value="preview">
        <div className="overflow-hidden rounded-lg border">
          <ScrollArea className="flex max-h-96 min-h-40 flex-col">
            <div className="px-3 py-2">
              {value.trim() ? (
                <ResponseMarkdown text={value} />
              ) : (
                <p className="text-muted-foreground">Nothing to preview.</p>
              )}
            </div>
          </ScrollArea>
        </div>
      </TabsContent>
    </Tabs>
  );
}
