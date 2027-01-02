"use dom";

import "./composer-editor.dom.css";
import type { ComposerMentionData } from "@chef/ui/components/composer";
import {
  ComposerEditor,
  type ComposerEditorHandle,
  type ComposerEditorValue,
} from "@chef/ui/components/composer-editor";
import { ForgeItemIcon, type ForgeItemIconProps } from "@chef/ui/components/forge-item-icon";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

import bold from "../../assets/fonts/Allo-Bold.ttf";
import medium from "../../assets/fonts/Allo-Medium.ttf";
import regular from "../../assets/fonts/Allo-Regular.ttf";
import semibold from "../../assets/fonts/Allo-SemiBold.ttf";
import type { MentionQuery } from "../model/prompt";
import { ComposerEditorDomView } from "./composer-editor.dom-view";

for (const [weight, source] of [
  ["400", regular],
  ["500", medium],
  ["600", semibold],
  ["700", bold],
] as const) {
  document.fonts.add(new FontFace("Allo", `url("${source}")`, { weight }));
}

export type EditorDraft = { readonly revision: number; readonly value: ComposerEditorValue };

export default function ComposerEditorDom({
  draft,
  inserts,
  blurs,
  pictures,
  forgeItems,
  placeholder,
  suggestion,
  open,
  dark,
  disabled,
  autoFocus,
  wave,
  onChange,
  onTrigger,
  onFocused,
  onHeight,
}: {
  readonly draft: EditorDraft;
  readonly inserts: ReadonlyArray<ComposerMentionData>;
  readonly blurs: number;
  readonly pictures: Readonly<Record<string, string>>;
  readonly forgeItems: Readonly<Record<string, ForgeItemIconProps["item"]>>;
  readonly placeholder: string;
  readonly suggestion: string | null;
  readonly open: boolean;
  readonly dark: boolean;
  readonly disabled: boolean;
  readonly autoFocus: boolean;
  readonly wave: "idle" | "working" | "landed";
  readonly onChange: (revision: number, value: ComposerEditorValue) => Promise<void>;
  readonly onTrigger: (trigger: MentionQuery | null) => Promise<void>;
  readonly onFocused: (focused: boolean) => Promise<void>;
  readonly onHeight: (height: number) => Promise<void>;
  readonly dom?: import("expo/dom").DOMProps;
}) {
  const editor = useRef<ComposerEditorHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const revision = useRef(draft.revision);
  const inserted = useRef(0);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    if (draft.revision === revision.current) return;
    revision.current = draft.revision;
    editor.current?.setValue(draft.value);
  }, [draft]);

  useEffect(() => {
    for (const mention of inserts.slice(inserted.current)) editor.current?.insertMention(mention);
    inserted.current = inserts.length;
  }, [inserts]);

  useEffect(() => {
    if (blurs > 0 && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [blurs]);

  useEffect(() => {
    const element = box.current;

    if (!element) return;

    const observer = new ResizeObserver(() => void onHeight(element.offsetHeight));
    observer.observe(element);

    return () => observer.disconnect();
  }, [onHeight]);

  const picture = useCallback(
    (mention: ComposerMentionData) => {
      const item = forgeItems[mention.key];

      if (item) return <ForgeItemIcon item={item} />;
      const source = pictures[mention.key];

      return source ? (
        <img src={source} alt="" className="size-4 shrink-0 rounded-sm object-cover" />
      ) : undefined;
    },
    [forgeItems, pictures],
  );

  return (
    <ComposerEditorDomView
      open={open}
      wave={wave}
      boxRef={box}
      onEmptyClick={() => editor.current?.focus()}
      onFocused={(focused) => void onFocused(focused)}
    >
      <ComposerEditor
        ref={editor}
        value={draft.value}
        onChange={(value) => void onChange(revision.current, value)}
        onTriggerChange={(trigger) =>
          void onTrigger(trigger && { trigger: trigger.character, query: trigger.query })
        }
        renderMentionIcon={picture}
        placeholder={placeholder}
        suggestion={suggestion ?? undefined}
        suggestionKey="Space"
        disabled={disabled}
        busy={wave === "working"}
        autoFocus={autoFocus}
        aria-label="Prompt"
      />
      {suggestion ? (
        <button
          type="button"
          className="sr-only"
          onClick={() => {
            editor.current?.focus();
            editor.current?.setValue({ text: suggestion, mentions: [] });
          }}
        >
          Use suggested message
        </button>
      ) : null}
    </ComposerEditorDomView>
  );
}
