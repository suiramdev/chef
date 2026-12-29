import { Button } from "@chef/ui/components/button";
import {
  Composer,
  ComposerControl,
  ComposerDropOverlay,
  ComposerFooter,
  ComposerFooterEnd,
  ComposerFooterStart,
  ComposerMenu,
  ComposerMenuNote,
  ComposerMenuPopover,
  ComposerSubmit,
  ComposerUsage,
  ComposerWave,
  type ComposerSubmitProps,
  type ComposerWaveProps,
} from "@chef/ui/components/composer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAttach } from "@pixilui/icons/react/attach";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconStop } from "@pixilui/icons/react/stop";
import type { ChangeEvent, ComponentProps, FormEvent, ReactNode, Ref } from "react";

export function ProjectMentionIconView({ image }: { image?: string | null }) {
  return image ? (
    <img src={image} alt="" className="size-4 shrink-0 rounded-sm object-cover" />
  ) : (
    <IconFolders aria-hidden="true" />
  );
}

export function ComposerButtonView({
  label,
  hint = label,
  ...props
}: ComponentProps<typeof ComposerControl> & { label: string; hint?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<ComposerControl aria-label={label} {...props} />} />
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  );
}

export function AttachButtonView({ disabled, onAttach }: { disabled: boolean; onAttach(): void }) {
  return (
    <ComposerButtonView
      label="Attach files"
      icon={<IconAttach />}
      disabled={disabled}
      onClick={onAttach}
    />
  );
}

export function RephraseButtonView({
  id,
  rephrasing,
  disabled,
  onRephrase,
  onStop,
}: {
  id?: string;
  rephrasing: boolean;
  disabled: boolean;
  onRephrase(): void;
  onStop(): void;
}) {
  return (
    <ComposerButtonView
      id={id}
      label={rephrasing ? "Stop rephrasing" : "Rephrase prompt"}
      hint={rephrasing ? "Stop rephrasing (Esc)" : "Rephrase prompt with AI"}
      icon={rephrasing ? <IconStop fill="currentColor" /> : <IconEnhance />}
      disabled={!rephrasing && disabled}
      onClick={() => (rephrasing ? onStop() : onRephrase())}
      onKeyDown={(event) => {
        if (event.key === "Escape" && rephrasing) {
          event.preventDefault();
          onStop();
        }
      }}
    />
  );
}

export function RephrasedNoteView({ onUndo }: { onUndo(): void }) {
  return (
    <span className="flex items-center gap-1 ps-1.5 text-sm text-muted-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-300 motion-reduce:animate-in motion-reduce:fade-in-0">
      <IconAi aria-hidden="true" className="size-4 text-chart-2" />
      Rephrased
      <Button type="button" variant="ghost" size="sm" onClick={onUndo}>
        Undo
      </Button>
    </span>
  );
}

export function PromptSubmitView(props: ComposerSubmitProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={<ComposerSubmit {...props} />} />
      <TooltipContent>{props.label}</TooltipContent>
    </Tooltip>
  );
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

const tokens = (count: number) => compact.format(count).replace("K", "k");

export function PromptContextUsageView({
  usedTokens,
  contextWindow,
}: {
  usedTokens: number;
  contextWindow: number;
}) {
  const percent = Math.round((usedTokens / contextWindow) * 100);

  return (
    <ComposerUsage
      percent={percent}
      label={`Context used: ${tokens(usedTokens)} of ${tokens(contextWindow)} tokens, ${percent}%`}
    />
  );
}

export function PromptMenuView({
  id,
  label,
  notes,
  getAnchorRect,
  children,
}: {
  id: string;
  label?: string;
  notes: ReadonlyArray<string>;
  getAnchorRect(): DOMRect | null;
  children?: ReactNode;
}) {
  const listed = Boolean(children);

  return (
    <ComposerMenuPopover open={listed || notes.length > 0} getAnchorRect={getAnchorRect}>
      {listed && (
        <ComposerMenu id={id} aria-label={label}>
          {children}
        </ComposerMenu>
      )}
      {notes.map((note) => (
        <ComposerMenuNote key={note}>{note}</ComposerMenuNote>
      ))}
    </ComposerMenuPopover>
  );
}

export function PromptComposerView({
  id,
  ref,
  formLabel,
  onSubmit,
  onKeyDown,
  onDragEnter,
  onDragOver,
  onDragLeave,
  onDrop,
  find,
  header,
  menu,
  editor,
  issue,
  actions,
  end,
  wave,
  dragging,
  pickerRef,
  onPick,
  hasRepositories,
  suggesting,
  rephraseAvailable,
  status,
}: {
  id: string;
  ref?: Ref<HTMLFormElement>;
  formLabel: string;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  find?: ReactNode;
  header?: ReactNode;
  menu?: ReactNode;
  editor: ReactNode;
  issue?: string;
  actions: ReactNode;
  end: ReactNode;
  wave: ComposerWaveProps["state"];
  dragging: boolean;
  pickerRef?: Ref<HTMLInputElement>;
  onPick(event: ChangeEvent<HTMLInputElement>): void;
  hasRepositories: boolean;
  suggesting: boolean;
  rephraseAvailable: boolean;
  status: string;
} & Pick<
  ComponentProps<typeof Composer>,
  "onKeyDown" | "onDragEnter" | "onDragOver" | "onDragLeave" | "onDrop"
>) {
  return (
    <form ref={ref} aria-label={formLabel} className="w-full" onSubmit={onSubmit}>
      <Composer
        onKeyDown={onKeyDown}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {find && <div className="px-2 pt-2">{find}</div>}
        {header}
        {menu}
        {editor}
        {issue && (
          <p id={`${id}-error`} role="alert" className="px-4 pb-1 text-sm text-destructive">
            {issue}
          </p>
        )}
        <ComposerFooter>
          <ComposerFooterStart>{actions}</ComposerFooterStart>
          <ComposerFooterEnd>{end}</ComposerFooterEnd>
        </ComposerFooter>
        <ComposerWave state={wave} />
        <ComposerDropOverlay visible={dragging} />
      </Composer>
      <input
        ref={pickerRef}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        aria-hidden
        onChange={onPick}
      />
      <p id={`${id}-help`} className="sr-only">
        {`Type @ to mention an agent, a project, a mission, a skill, a connector, an issue or a pull request${hasRepositories ? ", or a repository, folder or file" : ""}. To search one kind, type # for issues and missions, ! for issues and pull requests, or / for skills and connectors. Attach files with the paperclip button, by dropping them, or by pasting them. Enter to send, Shift+Enter for a new line.${hasRepositories ? "" : " You can add repositories to this Project in Settings."}`}
        {suggesting && " Press Tab to use the suggested message."}
        {rephraseAvailable &&
          " Type /rephrase or use the Rephrase button to rewrite your prompt with AI."}
      </p>
      <p role="status" className="sr-only">
        {status}
      </p>
    </form>
  );
}
