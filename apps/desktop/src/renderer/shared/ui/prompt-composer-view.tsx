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
  ComposerVoiceEnd,
  ComposerVoiceStatus,
  ComposerVoiceText,
  ComposerVoiceWave,
  ComposerWave,
  type ComposerSubmitProps,
  type ComposerVoiceSpeaker,
  type ComposerWaveProps,
} from "@chef/ui/components/composer";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { IconAi } from "@pixilui/icons/react/ai";
import { IconAttach } from "@pixilui/icons/react/attach";
import { IconDictate } from "@pixilui/icons/react/dictate";
import { IconEnhance } from "@pixilui/icons/react/enhance";
import { IconFolders } from "@pixilui/icons/react/folders";
import { IconMute } from "@pixilui/icons/react/mute";
import { IconStop } from "@pixilui/icons/react/stop";
import { IconVoiceMode } from "@pixilui/icons/react/voice-mode";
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
    <span className="flex items-center gap-1 ps-1.5 text-body text-muted-foreground motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-300 motion-reduce:animate-in motion-reduce:fade-in-0">
      <IconAi aria-hidden="true" className="size-4 text-chart-2" />
      Rephrased
      <Button type="button" variant="ghost" size="sm" onClick={onUndo}>
        Undo
      </Button>
    </span>
  );
}

export function DictateButtonView({
  id,
  dictating,
  disabled,
  onDictate,
  onFinish,
}: {
  id?: string;
  dictating: boolean;
  disabled: boolean;
  onDictate(): void;
  onFinish(): void;
}) {
  return (
    <ComposerButtonView
      id={id}
      label={dictating ? "Stop dictating" : "Dictate"}
      hint={dictating ? "Stop dictating (Esc)" : "Dictate"}
      icon={<IconDictate />}
      engaged={dictating}
      disabled={disabled}
      onClick={() => (dictating ? onFinish() : onDictate())}
      onKeyDown={(event) => {
        if (event.key === "Escape" && dictating) {
          event.preventDefault();
          onFinish();
        }
      }}
    />
  );
}

export function StartConversationButtonView({
  disabled,
  onStart,
}: {
  disabled: boolean;
  onStart(): void;
}) {
  return (
    <ComposerButtonView
      label="Start voice conversation"
      icon={<IconVoiceMode />}
      disabled={disabled}
      onClick={onStart}
    />
  );
}

export function MuteButtonView({ muted, onToggle }: { muted: boolean; onToggle(): void }) {
  return (
    <ComposerControl icon={<IconMute />} aria-pressed={muted} onClick={onToggle}>
      Mute
    </ComposerControl>
  );
}

export function VoiceStatusView({ children }: { children?: ReactNode }) {
  return <ComposerVoiceStatus>{children}</ComposerVoiceStatus>;
}

export function EndConversationButtonView({ id, onEnd }: { id?: string; onEnd(): void }) {
  return (
    <ComposerVoiceEnd id={id} type="button" onClick={onEnd}>
      End
    </ComposerVoiceEnd>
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
  voice = "none",
  voiceLevel,
  conversation,
  conversationMuted = false,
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
  voice?: ComposerVoiceSpeaker;
  voiceLevel?(): number;
  conversation?: string;
  conversationMuted?: boolean;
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
        data-voice={voice === "none" ? undefined : voice}
        onKeyDown={onKeyDown}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {find && <div className="px-2 pt-2">{find}</div>}
        {header}
        {menu}
        <div hidden={conversation !== undefined}>{editor}</div>
        {conversation !== undefined && (
          <ComposerVoiceText muted={conversationMuted}>{conversation}</ComposerVoiceText>
        )}
        {issue && (
          <p id={`${id}-error`} role="alert" className="px-4 pb-1 text-body text-destructive">
            {issue}
          </p>
        )}
        <ComposerFooter>
          <ComposerFooterStart>{actions}</ComposerFooterStart>
          <ComposerFooterEnd>{end}</ComposerFooterEnd>
        </ComposerFooter>
        <ComposerVoiceWave speaker={voice} level={voiceLevel} />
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
