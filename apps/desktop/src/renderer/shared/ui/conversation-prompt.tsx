import { IconArrowUp } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconArrowUp";
import { IconLoader } from "@central-icons-react/round-outlined-radius-3-stroke-2/IconLoader";
import type { Repository } from "@chef/domain";
import { Button } from "@chef/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@chef/ui/components/tooltip";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

// Adapted from AgentUI Prompt Input (published as MIT):
// https://www.agentui.pro/r/prompt-input/raw
// Chef owns the controlled draft, native form, IME-safe submission and Base UI actions.
export function repositoryMention(repository: Repository, repositories: ReadonlyArray<Repository>) {
  const duplicate = repositories.some(
    (item) => item.id !== repository.id && item.name === repository.name,
  );

  return `@${repository.name}${duplicate ? `:${repository.id}` : ""}`;
}

export function containsRepositoryMention(value: string, mention: string) {
  const token = mention.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return new RegExp(`(?:^|\\s)${token}(?=$|[\\s,;!?]|[.:](?:\\s|$))`, "u").test(value);
}

export function mentionedRepositoryIds(value: string, repositories: ReadonlyArray<Repository>) {
  return repositories
    .filter((repository) =>
      containsRepositoryMention(value, repositoryMention(repository, repositories)),
    )
    .map((repository) => repository.id);
}

export function ConversationPrompt({
  value,
  onValueChange,
  repositories,
  onSubmit,
  busy = false,
  disabled = false,
  submitDisabled = false,
  submitLabel = "Send message",
  submitProgress,
  label = "Message",
  error,
  autoFocus = false,
  inputRef,
  children,
}: {
  value: string;
  onValueChange(value: string): void;
  repositories: ReadonlyArray<Repository>;
  onSubmit(): void;
  busy?: boolean;
  disabled?: boolean;
  submitDisabled?: boolean;
  submitLabel?: string;
  submitProgress?: string;
  label?: string;
  error?: string;
  autoFocus?: boolean;
  inputRef?: (element: HTMLTextAreaElement | null) => void;
  children?: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; end: number; query: string }>();
  const [cursor, setCursor] = useState(0);
  const matches = mention
    ? repositories.filter((repository) =>
        repository.name.toLocaleLowerCase().includes(mention.query.toLocaleLowerCase()),
      )
    : [];

  const active = Math.min(cursor, Math.max(0, matches.length - 1));

  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useEffect(() => {
    if (mention && matches.length > 0)
      document.getElementById(`${id}-repository-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [id, active, mention, matches.length]);

  function inspectMention(text: string, caret: number) {
    const match = /(?:^|\s)@([^@\n]*)$/.exec(text.slice(0, caret));
    setMention(
      match ? { start: caret - match[1]!.length - 1, end: caret, query: match[1]! } : undefined,
    );

    setCursor(0);
  }

  function choose(repository: Repository) {
    if (!mention) return;
    const token = `${repositoryMention(repository, repositories)} `;
    onValueChange(value.slice(0, mention.start) + token + value.slice(mention.end));
    const caret = mention.start + token.length;
    setMention(undefined);
    queueMicrotask(() => {
      input.current?.focus();
      input.current?.setSelectionRange(caret, caret);
    });
  }

  return (
    <form
      aria-label={label === "Prompt" ? "New thread" : "Send message"}
      onSubmit={(event) => {
        event.preventDefault();

        if (!busy && !disabled && !submitDisabled) onSubmit();
      }}
      className="w-full"
    >
      <div
        className={`relative rounded-2xl border border-border bg-card has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-ring ${label === "Prompt" ? "p-3" : "flex flex-wrap items-start gap-2 p-1"}`}
      >
        <label htmlFor={`${id}-prompt`} className="sr-only">
          {label}
        </label>
        <textarea
          id={`${id}-prompt`}
          name="prompt"
          ref={(element) => {
            input.current = element;
            inputRef?.(element);
          }}
          autoComplete="off"
          rows={label === "Prompt" ? 3 : 2}
          value={value}
          disabled={disabled}
          placeholder={
            label === "Prompt"
              ? "What would you like to work on? @ to mention a repository"
              : "Ask a follow-up…"
          }
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : `${id}-help`}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={!!mention && matches.length > 0}
          aria-controls={mention && matches.length > 0 ? `${id}-repositories` : undefined}
          aria-activedescendant={
            mention && matches.length > 0 ? `${id}-repository-${active}` : undefined
          }
          onChange={(event) => {
            onValueChange(event.target.value);
            inspectMention(event.target.value, event.target.selectionStart);
          }}
          onFocus={(event) => {
            if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd)
              inspectMention(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onClick={(event) => {
            if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd)
              inspectMention(event.currentTarget.value, event.currentTarget.selectionStart);
          }}
          onSelect={(event) => {
            const { value: text, selectionStart, selectionEnd } = event.currentTarget;

            if (selectionStart !== selectionEnd) setMention(undefined);
            else if (mention?.end !== selectionStart) inspectMention(text, selectionStart);
          }}
          onBlur={() => setMention(undefined)}
          onKeyDown={(event) => {
            if (
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 ||
              event.defaultPrevented
            )
              return;

            if (
              mention &&
              matches.length > 0 &&
              !event.shiftKey &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.altKey
            ) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setCursor(
                  (active + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length,
                );

                return;
              }

              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                choose(matches[active]!);

                return;
              }
            }

            if (mention && event.key === "Escape") {
              event.preventDefault();
              setMention(undefined);

              return;
            }

            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className={`block resize-none field-sizing-content overflow-y-auto bg-transparent px-1 py-2 text-base leading-6 break-words text-foreground outline-none placeholder:text-muted-foreground forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2 md:text-sm ${label === "Prompt" ? "max-h-48 w-full" : "max-h-10 min-w-0 flex-1 sm:max-h-24"}`}
        />
        {mention && matches.length > 0 && (
          <div
            id={`${id}-repositories`}
            role="listbox"
            aria-label="Repositories"
            className={`max-h-48 overflow-y-auto rounded-lg border bg-popover p-1 ${label === "Prompt" ? "" : "order-last basis-full"}`}
          >
            {matches.map((repository, index) => (
              <button
                key={repository.id}
                id={`${id}-repository-${index}`}
                type="button"
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(repository)}
                className={`block w-full rounded-md px-3 py-2 text-start text-sm break-words focus-visible:outline-2 focus-visible:outline-ring ${index === active ? "bg-accent text-accent-foreground" : "text-popover-foreground hover:bg-accent"}`}
              >
                <span className="block">{repositoryMention(repository, repositories)}</span>
                <span className="block text-xs break-all text-muted-foreground">
                  {repository.repositoryPath}
                </span>
              </button>
            ))}
          </div>
        )}
        <div
          className={
            label === "Prompt"
              ? "mt-2 flex flex-wrap items-center gap-2"
              : "flex shrink-0 items-center gap-2"
          }
        >
          {children}
          <Tooltip>
            <TooltipTrigger
              type="submit"
              render={
                <Button
                  size={label === "Prompt" ? "default" : "icon"}
                  aria-label={submitLabel}
                  aria-busy={busy}
                  disabled={busy || disabled || submitDisabled}
                  className="ms-auto"
                />
              }
            >
              {label === "Prompt" ? (
                <>
                  {busy && <IconLoader aria-hidden="true" className="motion-safe:animate-spin" />}
                  {busy ? (submitProgress ?? submitLabel) : submitLabel}
                </>
              ) : (
                <IconArrowUp aria-hidden="true" />
              )}
            </TooltipTrigger>
            <TooltipContent>{submitLabel}</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <p
        id={`${id}-help`}
        className={label === "Prompt" ? "mt-2 text-xs text-muted-foreground" : "sr-only"}
      >
        {repositories.length > 0
          ? "Type @ to choose repository context. Enter to send, Shift+Enter for a new line."
          : "Enter to send, Shift+Enter for a new line. You can add repositories to this Project in Settings."}
      </p>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
